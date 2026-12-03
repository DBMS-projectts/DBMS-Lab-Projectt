# SMTP setup for LIMS verification emails

LIMS emails 6-digit verification codes (registration and password reset)
through the university's Google Workspace mailbox over SMTP
(`smtp.gmail.com`, port 587, STARTTLS). Google does not allow the normal
account password for SMTP - you must create an **App Password** and give
it to the backend through environment variables. Nothing is hardcoded,
and no real credential belongs in the repository.

## 1. Create the Google App Password

Use the Workspace mailbox that will send the codes (for example the
library's mailbox). Then:

1. Sign in to that account at <https://myaccount.google.com>.
2. Go to **Security** and make sure **2-Step Verification** is **On**
   (App Passwords only exist when it is).
3. Open **Security -> 2-Step Verification -> App passwords**
   (or go directly to <https://myaccount.google.com/apppasswords>).
4. Type a name for the app, e.g. `LIMS`, and click **Create**.
5. Copy the 16-character password Google shows. You will not be able to
   see it again - if you lose it, delete it there and create a new one.
   (Spaces in the shown password are ignored by Google; you can paste it
   with or without them.)

## 2. Set the environment variables (Windows PowerShell)

The backend reads five variables: `MAIL_HOST`, `MAIL_PORT`,
`MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM`. `MAIL_USERNAME` and
`MAIL_FROM` are the same Workspace mailbox from step 1.

### Option A - permanent (recommended for IntelliJ runs)

Run once in PowerShell, then **fully close and reopen IntelliJ IDEA** so
it inherits the new values:

```powershell
[Environment]::SetEnvironmentVariable("MAIL_HOST", "smtp.gmail.com", "User")
[Environment]::SetEnvironmentVariable("MAIL_PORT", "587", "User")
[Environment]::SetEnvironmentVariable("MAIL_USERNAME", "your-mailbox@iiuc.ac.bd", "User")
[Environment]::SetEnvironmentVariable("MAIL_PASSWORD", "your-16-character-app-password", "User")
[Environment]::SetEnvironmentVariable("MAIL_FROM", "your-mailbox@iiuc.ac.bd", "User")
```

### Option B - one PowerShell window only

These last only for that window, so the backend must be started from the
same window (for example with `mvn spring-boot:run`):

```powershell
$env:MAIL_HOST = "smtp.gmail.com"
$env:MAIL_PORT = "587"
$env:MAIL_USERNAME = "your-mailbox@iiuc.ac.bd"
$env:MAIL_PASSWORD = "your-16-character-app-password"
$env:MAIL_FROM = "your-mailbox@iiuc.ac.bd"
```

Alternatively, the same five names can be set in the IntelliJ run
configuration's **Environment variables** field.

## 3. Restart the backend

In IntelliJ IDEA: click **Stop** (the red square) in the Run window,
then **Run** the application again. Wait for
`Tomcat started on port 8080` in the log.

## 4. Test registration end to end

Serve the frontend on port 5500 (for example VS Code Live Server), open
it, and click **Sign in**.

**Student**

1. On the **Student** tab, click **Create account**.
2. Fill in the details with a student address ending in
   `@ugrad.iiuc.ac.bd` and click **Send Verification Code**.
3. Read the code from that mailbox's inbox (step 5) and type it on the
   **Verify email** step, then click **Verify Account**.
4. Sign in with the new account - it has the **STUDENT** role.

**Teacher**

1. Same flow, but use an address ending in `@iiuc.ac.bd` and start from
   the **Teacher** tab.
2. The account is created with the **TEACHER** role - the role always
   comes from the verified email domain, never from the form.

Addresses from any other domain (Gmail included) are refused, and no
administrator account can ever be created this way.

## 5. Verify real delivery

- The email arrives with the subject
  **"Your LIMS Registration Verification Code"** (password resets use
  **"Your LIMS Password Reset Verification Code"**) and shows the code
  in large type. If it is not in the Inbox, check Spam/Promotions.
- **Dev console mode warning:** if `MAIL_HOST` is not set, no email is
  sent at all - the backend logs a line starting with
  `DEV CONSOLE MAIL (no SMTP configured)` containing the code. That mode
  is for local demos only; a code in the log is *not* proof of delivery.
- If the page answers **"The verification email could not be sent"**
  (HTTP 502), the backend log contains the technical cause. The usual
  reasons: the App Password is wrong or was revoked, 2-Step Verification
  is off, or `MAIL_USERNAME` is not the mailbox the App Password belongs
  to. Fix the variable, restart (step 3), and request a new code.

## 6. Remaining user-side checklist

- [ ] A Google Workspace mailbox exists for sending (library mailbox).
- [ ] 2-Step Verification is On for that mailbox.
- [ ] An App Password named `LIMS` has been created for it.
- [ ] The five `MAIL_*` variables are set (Option A or B above) with
      that App Password - never the account's normal password.
- [ ] IntelliJ IDEA was fully restarted after setting them.
- [ ] A test student (`@ugrad.iiuc.ac.bd`) and a test teacher
      (`@iiuc.ac.bd`) registration both received a real email.
- [ ] `LIMS_ADMIN_EMAIL` / `LIMS_ADMIN_PASSWORD` removed again after the
      first-admin bootstrap, if they were used.
- [ ] No real password or App Password has been committed to git -
      `.env.example` contains placeholders only.
