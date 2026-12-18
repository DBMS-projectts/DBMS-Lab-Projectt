package com.lims.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Moderation must catch clear abuse / violent threats in English, Bangla
 * and Banglish, while leaving academic, literary and merely rude text for
 * human review (PENDING), never auto-rejecting it.
 */
class ModerationServiceTest {
    private final ModerationService moderation = new ModerationService();

    @Test
    void cleanBookRequestPasses() {
        assertFalse(moderation.check("Introduction to Algorithms",
            "Needed for CSE course, please add this book").flagged());
    }

    @Test
    void academicSensitiveWordsAreNotAutoRejected() {
        // History / literature / research contexts must reach a human.
        assertFalse(moderation.check("The Killing Fields",
            "History book about war and violence in the twentieth century").flagged());
        assertFalse(moderation.check("Murder Mystery Collection",
            "Detective stories for the literature shelf").flagged());
        assertFalse(moderation.check("Violence Against Women: A Study",
            "Research book for sociology assignment").flagged());
        assertFalse(moderation.check("Sex Education for Adolescents",
            "Health science reference").flagged());
    }

    @Test
    void mildRudenessGoesToAdminQueueNotAutoReject() {
        assertFalse(moderation.check("Stupid system",
            "This damn catalogue is useless").flagged());
    }

    @Test
    void clearProfanityAndGaliAreAutoRejected() {
        // Live-test regression: "bullshit" reached PENDING instead of
        // AUTO_REJECTED because shit/bullshit were missing from the list.
        assertTrue(moderation.check("TEST auto reject check",
            "this is bullshit service").flagged());
        assertTrue(moderation.check("shit", "bad service").flagged());
        assertTrue(moderation.check("shala harami", "book nai keno").flagged());
        assertTrue(moderation.check("শালা হারামি", "বই নাই কেন").flagged());
    }

    @Test
    void liveProblemReportGaliIsAutoRejected() {
        // Live regression 2026-12-16: these Problem Reports reached
        // Submitted instead of auto-rejected (sala/heda were missing).
        assertTrue(moderation.check("To the librarian",
            "Hey you chodna fucking book i dont need here heda sala kutta").flagged());
        assertTrue(moderation.check("Fuck you nabir", "Fuck you nabir").flagged());
        assertTrue(moderation.check("sala", "heda").flagged());
    }

    @Test
    void suffixedBanglishGaliInDescriptionIsAutoRejected() {
        // Live report 2026-12-18: abusive Book Request description reached
        // the admin queue instead of AUTO_REJECTED. Suffixed forms and
        // short gali were missing from the exact-token list.
        assertTrue(moderation.check("Some book",
            "salara book ta dao bal").flagged());
        assertTrue(moderation.check("Some book",
            "haramira putki").flagged());
        assertTrue(moderation.check("বই", "শালারা বই দে").flagged());
        // Salam / salad must never trip the sala stem.
        assertFalse(moderation.check("Salam and Culture",
            "Book about salam greeting and salad recipes").flagged());
    }

    @Test
    void englishAbuseIsAutoRejected() {
        ModerationService.Result result =
            moderation.check("Fuck this library", "you bastard librarian");
        assertTrue(result.flagged());
        assertEquals(ModerationService.CATEGORY_ABUSE, result.category());
    }

    @Test
    void stretchedLeetAndSpacedAbuseIsCaught() {
        assertTrue(moderation.check("fuuuck", "bad service").flagged());
        assertTrue(moderation.check("b1tch", "bad service").flagged());
        assertTrue(moderation.check("f u c k", "bad service").flagged());
        assertTrue(moderation.check("f.u.c.k", "bad service").flagged());
    }

    @Test
    void banglishAbuseIsAutoRejected() {
        assertTrue(moderation.check("khanki magi", "service kharap").flagged());
        assertTrue(moderation.check("tui ekta haramjada", "book nai keno").flagged());
    }

    @Test
    void banglaScriptAbuseIsAutoRejected() {
        assertTrue(moderation.check("খানকি মাগী", "সার্ভিস খারাপ").flagged());
    }

    @Test
    void violentThreatsAreAutoRejected() {
        assertEquals(ModerationService.CATEGORY_VIOLENCE,
            moderation.check("Warning", "I will kill you if the book is not added").category());
        assertTrue(moderation.check("Warning", "burn the library down").flagged());
        assertTrue(moderation.check("Sabdhan", "book na dile mere felbo").flagged());
        assertTrue(moderation.check("সাবধান", "বই না দিলে মেরে ফেলব").flagged());
    }

    @Test
    void harmVerbWithoutTargetIsNotAThreat() {
        assertFalse(moderation.check("How to Kill a Mockingbird",
            "Classic novel by Harper Lee, please add").flagged());
    }

    @Test
    void extraConfiguredTermsAreBlockedAndCanBeDisabled() {
        ModerationService custom = new ModerationService(true, "badwordx");
        assertTrue(custom.check("badwordx here", "please").flagged());
        ModerationService disabled = new ModerationService(false, "");
        assertFalse(disabled.check("fuck", "kill you").flagged());
    }

    @Test
    void emptyFieldsAreClean() {
        assertFalse(moderation.check(null, "  ", "").flagged());
    }
}
