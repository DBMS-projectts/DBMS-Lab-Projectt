package com.lims.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Server-side moderation for Request &amp; Feedback submissions.
 *
 * <p>Deliberately conservative: only clear abusive language or clear
 * violent threats are auto-rejected. Mild words, single sensitive words in
 * an academic/literary/historical context (a book about war, a murder
 * mystery, research on violence), and anything uncertain are NOT flagged
 * here — they stay PENDING for a human admin to review. That trade-off
 * (some borderline text reaches the admin queue) is intentional: a false
 * auto-rejection of a legitimate book request is worse than an admin
 * reading one rude sentence.
 *
 * <p>Text is normalised before matching: Unicode NFKC, lower-case,
 * zero-width characters removed, common leetspeak folded back to letters,
 * repeated letters collapsed ("fuuuck" -&gt; "fuck"), and punctuation
 * treated as token boundaries, so "f.u.c.k" and "f u c k" style spacing is
 * also caught for the strongest terms. English, Bangla script and Banglish
 * (Roman Bengali) terms are covered.
 *
 * <p>The matched category is internal metadata for staff; it must never be
 * returned to the requester, and neither must this word list.
 *
 * <p>Policy is configurable without code changes:
 * {@code lims.moderation.enabled} (default true) and
 * {@code lims.moderation.extra-blocked-terms} (comma-separated extra terms,
 * matched the same way as the built-in strong terms).
 */
@Service
public class ModerationService {

    public record Result(boolean flagged, String category) {
        static final Result CLEAN = new Result(false, null);
    }

    public static final String CATEGORY_ABUSE = "ABUSE";
    public static final String CATEGORY_VIOLENCE = "VIOLENCE";

    private final boolean enabled;
    private final Set<String> extraTerms;

    public ModerationService(
            @Value("${lims.moderation.enabled:true}") boolean enabled,
            @Value("${lims.moderation.extra-blocked-terms:}") String extraBlockedTerms) {
        this.enabled = enabled;
        this.extraTerms = parseTerms(extraBlockedTerms);
    }

    /** Test-friendly constructor with the default policy. */
    public ModerationService() {
        this(true, "");
    }

    private static Set<String> parseTerms(String csv) {
        if (csv == null || csv.isBlank()) return Set.of();
        List<String> terms = new ArrayList<>();
        for (String part : csv.split(",")) {
            String term = collapseRepeats(normalize(part).strip(), 1);
            if (!term.isEmpty()) terms.add(term);
        }
        return Set.copyOf(terms);
    }

    /**
     * Checks every user-supplied field of a submission. Returns flagged
     * with an internal category only for clear abuse / violent threats.
     */
    public Result check(String... fields) {
        if (!enabled) return Result.CLEAN;
        StringBuilder joined = new StringBuilder();
        for (String field : fields) {
            if (field != null && !field.isBlank()) {
                joined.append(' ').append(field);
            }
        }
        if (joined.length() == 0) return Result.CLEAN;

        String normalized = normalize(joined.toString());
        List<String> tokens = tokenize(normalized);
        // Threat matching keeps double letters ("kill" stays "kill");
        // abuse matching fully collapses stretches ("fuuuck" -> "fuck").
        List<String> threatTokens = tokens.stream()
            .map(t -> collapseRepeats(t, 2)).toList();
        List<String> collapsed = tokens.stream()
            .map(t -> collapseRepeats(t, 1)).toList();

        if (hasViolentThreat(normalized, threatTokens)) {
            return new Result(true, CATEGORY_VIOLENCE);
        }
        for (String token : collapsed) {
            if (STRONG_ABUSE_COLLAPSED.contains(token) || extraTerms.contains(token)) {
                return new Result(true, CATEGORY_ABUSE);
            }
        }
        // Spaced-out evasion of the strongest terms ("f u c k", "k h a n k i"):
        // join single-letter token runs and compare whole runs only, so normal
        // sentences can never combine across words into a false match.
        for (String run : singleLetterRuns(collapsed)) {
            if (STRONG_ABUSE_COLLAPSED.contains(run) || extraTerms.contains(run)) {
                return new Result(true, CATEGORY_ABUSE);
            }
        }
        return Result.CLEAN;
    }

    /* ------------------------------------------------------------------ */
    /* Violent threats: a harm verb aimed at a person/place, or a clear    */
    /* threat phrase. A lone sensitive word ("war", "killing" in a title,  */
    /* "violence in literature") never matches on its own.                 */
    /* ------------------------------------------------------------------ */

    private static final Set<String> HARM_VERBS = Set.of(
        "kill", "murder", "shoot", "stab", "beat", "attack", "hurt", "burn",
        "bomb", "strangle", "slaughter");
    private static final Set<String> TARGETS = Set.of(
        "you", "him", "her", "them", "librarian", "teacher", "staff",
        "admin", "sir", "madam", "library", "everyone", "everybody");

    private static final List<String> THREAT_PHRASES = List.of(
        // English
        "i will kill", "i'll kill", "gonna kill", "going to kill",
        "kill you", "murder you", "shoot you", "stab you", "beat you up",
        "burn the library", "burn down the library", "bomb the library",
        "blow up the library", "set fire to the library",
        // Banglish (Roman Bengali)
        "mere felbo", "mere felmu", "khun korbo", "khun kore felbo",
        "agun lagiye dibo", "agun lagay dibo", "pitiye mere",
        "guli kore dibo", "jobai kore",
        // Bangla script
        "মেরে ফেলব", "খুন করব", "খুন করে ফেলব", "আগুন লাগিয়ে দেব",
        "আগুন লাগিয়ে দিব", "পিটিয়ে মেরে", "গুলি করে দেব", "জবাই করে");

    private boolean hasViolentThreat(String normalized, List<String> collapsedTokens) {
        String padded = " " + normalized.replaceAll("\\s+", " ") + " ";
        for (String phrase : THREAT_PHRASES) {
            if (padded.contains(" " + phrase + " ")
                    || padded.contains(" " + phrase + ".")
                    || padded.contains(" " + phrase + "!")) {
                return true;
            }
        }
        // Harm verb with a person/place target within the next 3 tokens,
        // e.g. "kill the librarian", "attack them tomorrow".
        for (int i = 0; i < collapsedTokens.size(); i++) {
            if (!HARM_VERBS.contains(collapsedTokens.get(i))) continue;
            for (int j = i + 1; j < Math.min(i + 4, collapsedTokens.size()); j++) {
                if (TARGETS.contains(collapsedTokens.get(j))) return true;
            }
        }
        return false;
    }

    /* ------------------------------------------------------------------ */
    /* Strong abuse terms. Mild insults (stupid, idiot, damn, গাধা) are   */
    /* intentionally absent: they go to the admin queue as PENDING        */
    /* instead of being auto-rejected. Clear gali / profanity (shit,      */
    /* bullshit, shala, harami, ...) IS auto-rejected, per library rule.  */
    /* ------------------------------------------------------------------ */

    private static final Set<String> STRONG_ABUSE = Set.of(
        // English
        "fuck", "fucking", "fucked", "fucker", "fuckoff", "motherfucker",
        "motherfucking", "shit", "bullshit", "shitty", "bitch", "bitches",
        "bastard", "bastards", "asshole", "assholes", "arsehole", "cunt",
        "cunts", "whore", "whores", "slut", "sluts", "dick", "dickhead",
        "pussy", "prick", "wanker", "nigger", "nigga", "faggot", "retard",
        // Banglish (Roman Bengali)
        "khanki", "khankir", "magi", "magir", "chudi", "chudir", "choda",
        "chodar", "chodna", "chudna", "sala", "heda", "baler", "haramjada", "haramzadi", "harami",
        "shala", "kutta", "kuttar", "shuor", "shuorer", "shuyorer",
        "beshya", "randi",
        // Suffixed/plural forms students actually type (exact-token
        // matching missed these, so abusive descriptions reached PENDING)
        "salara", "shalara", "haramira", "kuttara", "magira",
        "khankira", "chodnara", "chudnara", "bal", "putki", "dhon",
        "lund", "gud",
        // Bangla script
        "খানকি", "খানকির", "মাগী", "মাগির", "চুদি", "চুদির", "চোদা",
        "চোদনা", "হারামজাদা", "হারামজাদি", "হারামি", "শালা", "কুত্তা",
        "কুত্তার", "শুয়োর", "শুয়োরের", "বেশ্যা", "রান্ডি",
        "শালারা", "হারামিরা", "কুত্তারা", "বাল", "পুটকি");

    /** STRONG_ABUSE with repeated letters fully collapsed, matching how
     *  submitted tokens are compared ("asshole" and "assshole" both
     *  become "ashole"). */
    private static final Set<String> STRONG_ABUSE_COLLAPSED = STRONG_ABUSE.stream()
        .map(t -> collapseRepeats(t, 1))
        .collect(java.util.stream.Collectors.toUnmodifiableSet());

    /* ------------------------------------------------------------------ */
    /* Normalisation helpers                                               */
    /* ------------------------------------------------------------------ */

    static String normalize(String text) {
        String s = Normalizer.normalize(text, Normalizer.Form.NFKC)
            .toLowerCase(Locale.ROOT);
        // Zero-width / invisible joiners used to break up words.
        s = s.replaceAll("[\\u200B-\\u200D\\uFEFF]", "");
        // Fold common leetspeak back to letters (only inside words matters;
        // standalone digits become letters but never match a term alone).
        StringBuilder folded = new StringBuilder(s.length());
        for (char c : s.toCharArray()) {
            folded.append(switch (c) {
                case '@' -> 'a';
                case '0' -> 'o';
                case '1', '!' -> 'i';
                case '3' -> 'e';
                case '4' -> 'a';
                case '5', '$' -> 's';
                case '7' -> 't';
                default -> c;
            });
        }
        return folded.toString();
    }

    /** Tokens are runs of letters/marks (keeps Bangla script intact). */
    static List<String> tokenize(String normalized) {
        List<String> tokens = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        normalized.codePoints().forEach(cp -> {
            int type = Character.getType(cp);
            if (Character.isLetter(cp)
                    || type == Character.NON_SPACING_MARK
                    || type == Character.COMBINING_SPACING_MARK) {
                current.appendCodePoint(cp);
            } else if (current.length() > 0) {
                tokens.add(current.toString());
                current.setLength(0);
            }
        });
        if (current.length() > 0) tokens.add(current.toString());
        return tokens;
    }

    /** Collapses letter runs longer than maxRun: with maxRun 1,
     *  "fuuuck" -> "fuck"; with maxRun 2, "killl" -> "kill" while
     *  "book" stays "book". */
    static String collapseRepeats(String token, int maxRun) {
        StringBuilder out = new StringBuilder(token.length());
        int run = 0;
        char prev = 0;
        for (char c : token.toCharArray()) {
            run = (c == prev) ? run + 1 : 1;
            prev = c;
            if (run <= maxRun) out.append(c);
        }
        return out.toString();
    }

    /** Joins runs of 3+ single-letter tokens: ["f","u","c","k"] -> "fuck". */
    static List<String> singleLetterRuns(List<String> tokens) {
        List<String> runs = new ArrayList<>();
        StringBuilder run = new StringBuilder();
        for (String token : tokens) {
            if (token.length() == 1) {
                run.append(token);
            } else {
                if (run.length() >= 3) runs.add(run.toString());
                run.setLength(0);
            }
        }
        if (run.length() >= 3) runs.add(run.toString());
        return runs;
    }
}
