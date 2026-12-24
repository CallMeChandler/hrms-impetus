# Implementation status

The status of each part of the specification, followed by known limits and the points that need a decision from Impetus Research. Setup and deployment are in [README.md](README.md).

## Built

### Foundation
- **Stack:** one Next.js 16 app (pages and server together), PostgreSQL through Drizzle ORM with SQL migrations, and an embedded PGlite database for development.
- **Branding:**
  - Colours come from the supplied logo: navy `#002060` with red and white.
  - Inter for the interface; a collapsible sidebar, a mobile drawer and global search (Ctrl K).
  - Notification bell, profile menu, toasts, confirmation dialogs, skeletons and empty states.
- **Sign-in:**
  - Passwordless email codes, with expiry, a resend cooldown, attempt limits, and limits per address and per network.
  - Codes are never logged in production. Unknown addresses get the same answer as known ones.
  - Exactly two Superadmins, fixed in code: admin@impetus-research.com and aakarsh0324@gmail.com. Everyone else must be an active employee with an `@impetus-research.com` address.
  - Superadmins confirm a fresh code before security changes.
  - Deactivating someone or changing their access ends their sessions straight away.
- **Roles and permissions:**
  - Default Superadmin, Admin, HR and Employee roles, plus custom roles built in a permission matrix.
  - Per-person extra grants or blocks, and roles limited to one office.
  - Privileged permissions (stamp, signature, official assets, security settings) can only be given by a Superadmin. No account can become a Superadmin through roles.
  - Every check runs on the server. Navigation and buttons follow the permissions.
- **Employees:**
  - Directory, profile, add, edit and bulk import from Excel or CSV with a preview.
  - Export, documents, activate or deactivate, and record an exit.
  - Bank, ID and salary details are visible only with the sensitive-data permission.
- **Custom fields:**
  - Eleven field types, required or optional, defaults, options and sections.
  - Ordering, visibility, whether employees can edit a field, and archiving without losing data.
- **Dashboards:**
  - The employee home and the admin home are built from widgets, with real figures only.
  - Each person can reorder and hide the widgets they're allowed to see.
- **Holidays:**
  - Separate Delhi and Bengaluru lists, imported from the supplied 2027 workbook.
  - Month, year and list views, with the person's own office selected by default.
  - Excel import with a preview and duplicate check. Editing needs the holiday permission.

### Documents and money
- **Salary slips:**
  - Layout matches the supplied PDF: Liberation Sans, the same tables and the stamp and signature positions.
  - Amounts are handled as exact decimals.
  - Draft, published and voided states. A correction creates a new revision instead of overwriting.
  - One slip per person per month, enforced.
  - Templates, bulk creation from last month or a template, and Excel import.
  - Email now, at a chosen date and time, or for a whole month at once.
- **Stamp and signature:**
  - Extracted from the supplied PDF with transparency kept, then encrypted in private storage.
  - Applied only on the server, only to the built-in salary slip and letter templates, and only by people with the matching permission.
  - Explicit confirmation is required. Every use is logged with the user, document, employee, asset version and revision.
  - A Superadmin can replace, revoke or reactivate them.
  - The portal states that they are images, not a cryptographic signature.
- **Document centre:**
  - Ten letter types with editable templates, placeholders (employee, dates, custom fields, values asked each time) and version history.
  - Letterhead PDF, draft and published states, revisions and unique references (for example IR/EXL/2026/0001).
  - Employees can request documents and download the ones issued to them.
- **Expenses:**
  - Claims with several receipts and camera capture.
  - Tesseract OCR runs locally. It fills empty fields only and highlights them for checking.
  - Duplicate-receipt block and possible-duplicate flag.
  - Approve (including a reduced amount with a reason), reject, ask a question, and mark reimbursed with a date and reference.
  - Self-approval and double payment are blocked. Export, and an overview with charts.

### Daily HR
- **Attendance:**
  - Check-in and check-out with late, early and work-from-home flags.
  - Month calendar, team day board and correction requests.
  - Manual edits by HR, Excel export, and office timings and working days per branch.
  - Can be switched off as a module.
- **Leave:**
  - Balances with annual or monthly accrual, a pro-rata share for joiners and automatic carry-forward up to a limit.
  - HR overrides and adjustments, half days, holidays and weekly offs skipped, and an attachment required for long leave.
  - Approve, reject or ask a question; a manager can approve if enabled.
  - Approval updates attendance straight away. Who's-away calendar and export.
- **Helpdesk:**
  - General queries go to HR.
  - Confidential and POSH matters go only to people with the matching permission.
  - The person raising a complaint can name the people it concerns. Those people lose access even if they are a Superadmin, and the person raising it can send it to one chosen reviewer only.
  - Internal notes. Confidential matters never appear in dashboards, notification text or exports, and every time one is opened it is logged.
- **Announcements:**
  - Audience by office and department, pinning, scheduling, expiry, attachments and read confirmations with a report.
  - A policy library with per-audience access.
- **Notifications and approvals:**
  - In-app notification centre, with email preferences per type.
  - One approvals inbox for leave, corrections, expense approvals and payments, document requests and new tickets.

### Completion
- **Onboarding and exit:** checklist templates, a board of open checklists, extra tasks per person, unpaid-expense summary on exit, quick links to relieving and experience letters.
- **Analytics:**
  - Headcount, joiners and leavers, attendance, leave by month and type, salary spend (only with salary access), expenses, and spending by category and office.
  - Filters for period, custom dates, office and department.
- **Audit log:** searchable and filterable, with paging. Entries can't be edited or deleted from the portal.
- **Settings:** company details, modules, email, branches and timings, departments, designations, employment types, custom fields, leave types, expense categories, and the stamp and signature.
- **Background worker:**
  - Sends queued email with retries and publishes scheduled announcements.
  - Sends daily birthday, anniversary and holiday reminders, and clears expired sign-in data.
  - Also available as `/api/cron` behind a secret.
- **Tests:** 30 automated tests, covering:
  - the email domain rule, OTP cooldown, expiry, attempt limits and hourly limits,
  - Superadmin restrictions and custom role scoping,
  - cross-employee salary slip access, unauthorised stamp and signature use, slip arithmetic, the PDF and duplicate slips,
  - Delhi and Bengaluru holiday separation, leave balances and carry-forward,
  - receipt parsing, expense transitions, self-approval, double payment and duplicate claims,
  - confidential grievance access.

## Not built, or only partly

- **Dark mode.** The interface is light only.
- **Statutory payroll.** No PF, ESI, TDS or professional tax calculations, as the specification asked. HR enters the amounts and the portal does the arithmetic.
- **Digital signatures.** Documents carry graphical stamp and signature images, not cryptographic (DSC or PKI) signatures.
- **Multi-stage approvals.** Approvals are single-stage. A reporting manager can optionally approve leave.
- **Vercel limits.** On Vercel, files go to a private Blob store and uploads are capped at 4 MB (Vercel's request limit). Vercel Cron runs once a day (Hobby plan), so email scheduled for later needs an outside scheduler calling `/api/cron`, or the Pro plan.
- **Virus scanning of uploads.** Uploads are type-checked by content, size-limited and encrypted, but not scanned.

## Points to confirm with Impetus Research

- **Bengaluru address:** not in the supplied files, so it's blank. Add it in Settings, then Branches.
- **Leave allowances:** the yearly days for casual, sick and earned leave weren't supplied and are set to 0. HR should enter them in Settings, then Leave types. The portal shows a notice until they're set.
- **Logo on salary slips:** the reference slip has no logo. Slips match it by default, and a Settings switch adds the logo.
- **Stamp address:** the stamp reads "New Delhi" and is used for both offices. Upload a Bengaluru stamp if one exists.
- **Bakrid 2027:** the workbook's weekday doesn't match its date. The portal uses the date and marks the holiday for review.
- **2026 holidays:** rows in the workbook's 2026 sheet with no office marked were skipped.
- **Holiday names:** they keep the workbook's spelling (for example "Independance Day"). They can be corrected in Holidays.
