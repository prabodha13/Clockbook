# ClockBook internal signing (company-managed Windows laptops)

No public certificate subscription is needed for this internal-only option, provided
the company authorises the dedicated internal signing key and device-trust policy.
Do not use it for public distribution or unmanaged devices. Do not disable
SmartScreen, execution policies, antivirus or other Windows controls. IT should
review and approve the trust decision, as the key can sign executable software.
If IT requires a hardware-backed or existing enterprise CA certificate, stop
and adapt the signing integration to that approved PKI instead of generating a
new exportable key.

## 1. Generate on a secure company-authorised Windows workstation

Run `desktop/installer/create-internal-certificate.ps1` in Windows PowerShell,
following your organisation's script execution policy. It creates an RSA 3072
code-signing-only, non-CA leaf certificate in the current user's personal
certificate store, and a password-protected PFX outside the repository at
`%LOCALAPPDATA%\ClockBookSigningPrivate`. The 2-year key is for ClockBook only.
It does not modify the trusted certificate stores. Keep the password and encrypted
PFX in a restricted company secrets vault; do not email, attach to chats, commit
them to GitHub, or place them in Railway. Keep credentials available for recovery.
Only use repository/team administrators who are authorised to manage the signing
key. Prefer a protected release environment/branch with trusted maintainers.

Files created:
- `ClockBook-Public.cer`: public certificate, safe for IT-managed trust deployment
  after verifying the SHA-256 certificate fingerprint through an independent channel.
- `ClockBook-Update-Public-Key.txt`: base64 public RSA SPKI pin (public GitHub variable).
- `ClockBook-Public-Certificate-Base64.txt`: base64 public DER (public GitHub variable).
- `ClockBook-Private.pfx`: **private**, encrypted signing key. Never give this to staff.

## 2. GitHub configuration

Under repository Settings > Secrets and variables > Actions, create two secrets:

- `CLOCKBOOK_QUICK_SWITCH_SIGNING_PFX_BASE64`: base64 of the password-protected PFX;
  use an approved secrets workflow (GitHub CLI stdin is preferred if available).
- `CLOCKBOOK_QUICK_SWITCH_SIGNING_PFX_PASSWORD`: the PFX password.

Create variables:

- `CLOCKBOOK_QUICK_SWITCH_UPDATE_PUBLIC_KEY`: contents of ClockBook-Update-Public-Key.txt.
- `CLOCKBOOK_QUICK_SWITCH_INTERNAL_CERT_BASE64`: contents of ClockBook-Public-Certificate-Base64.txt.
- `CLOCKBOOK_QUICK_SWITCH_INTERNAL_SIGNING`: 1
- `CLOCKBOOK_QUICK_SWITCH_SIGNED_BUILD`: 1
- `CLOCKBOOK_QUICK_SWITCH_PUBLISH_SIGNED`: 0 initially (pilot only)

Never share secrets in chat or repository files. This mode trusts the verified
purpose-limited public leaf certificate only on disposable GitHub-hosted CI
Windows runners to validate Authenticode. The private PFX must correspond to the
public certificate and pin. The build signs all three executables and the update
manifest. The independent release job verifies the installer signature, signer
pin, manifest signature, version, length and hash before publishing anything.

## 3. Pilot on a company laptop

IT or an authorised company administrator deploys the **public CER only** through
the existing endpoint management process after confirming the fingerprint.
The dedicated leaf must be trusted for Authenticode by Windows; policy-controlled
deployment typically uses Trusted Root Certification Authorities and Trusted
Publishers, retaining all applicable security controls. Do not have the app or
website install a trust anchor, do not copy the PFX to laptops, and do not ask
staff to approve a root certificate themselves. Stop if IT policy or Windows
security blocks the install.

Run the GitHub workflow manually, inspect all checks and download the signed
full or compatible fast-update artifact. Exit the installed companion, verify the
installer's Authenticode status is Valid on the pilot laptop, and install.
Confirm pairing, timer controls, lock/unlock, and keyboard shortcuts. The old
unsigned pilot cannot enable automatic updates until this signed bootstrap is installed.

## 4. Publish and enable employee downloads

Only after the pilot passes and IT has deployed trust to the intended laptops:
set `CLOCKBOOK_QUICK_SWITCH_PUBLISH_SIGNED=1` and run the workflow. In Railway,
set `CLOCKBOOK_QUICK_SWITCH_RELEASE_REPO` to the exact GitHub owner/repository.
For a private repository, add `CLOCKBOOK_QUICK_SWITCH_RELEASE_READ_TOKEN` as
a server-only, fine-grained token with Contents read access to only that repository.
Do not expose this token to employees. Set `CLOCKBOOK_QUICK_SWITCH_DISABLED` unset
or 0. ClockBook will display the Windows download link for a published release.
The first install requires company trust; future signed releases are automatically
checked and installed when the companion is hidden and disconnected. Test a
second signed release end to end on the pilot before wider deployment.

If certificate trust is removed or signatures fail, updates must be rejected.
If the key is compromised, disable updates and revoke/remove trust under IT
policy, clear the GitHub key secrets, and distribute a new trusted bootstrap.
Changing the public pin requires a new bootstrap. Plan certificate rotation
well in advance of expiration.
