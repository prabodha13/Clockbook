# ClockBook Quick Switch (Windows pilot)

This is an optional, per-user native Windows companion for the **existing** ClockBook browser application. Its only timer actions are Start, Pause, Resume and atomic Switch. The companion cannot track time without the signed-in browser, and cannot submit, edit, create, recover, delete or reassign tasks.

## Architecture and security

- Uses existing browser state and guards (active instance, idle detector permission, screen lock, away, recovery, pending forms and pending timer action).
- The companion listens only on IPv4 loopback; the exact production ClockBook HTTPS origin is pinned in both implementations. No browser token or session ID is transmitted or persisted. Pairing is explicit, single-connection, with a one-use 256-bit random code expiring in two minutes. After the upgraded browser and companion pair once, a reload of the same verified browser tab can reconnect within 90 seconds using a separate 256-bit credential held only in session storage (bound to the login/workspace scope locally). The companion keeps only its hash in memory, rotates it on every reconnect, and never receives the login token. Re-pair after logout, workspace/view change, deliberate disconnect, browser close, network loss, OS suspend/logoff, companion restart, or expired reconnect grace. Closing the tab immediately disconnects the transport; the short-lived credential expires independently on the companion. Older companions continue to support manual one-time pairing. A normal Windows lock clears cached tasks and any unconsumed pairing code, hides the window, blocks actions, and retains only an existing authenticated socket. Reopening after unlock requires a fresh browser snapshot. If a write was in flight on lock, the connection is closed and must be paired again; never retry an uncertain write automatically. No service, extension, admin privileges, activity monitoring or global key logging.
- The desktop receives a bounded, personal-only snapshot on demand, not the browser's full API response. Snapshots are cleared on window close/disconnect and never written to disk. Only shortcut, window size and position are persisted locally. Timer display is based on confirmed segments, not an independent recording engine.
- Browser requests use existing authenticated API transport; every action is revalidated against fresh tasks, expected task state and active timer state. The backend requires a live instance-bound session heartbeat, same-tenant strict ownership, today's scheduled todo or active/paused state, and the exact previously observed segment identifiers. The existing backend Start transaction pauses a prior timer and starts the new one atomically, retaining current prior-day, starting-count and audit rules. A failed or unknown result never auto-retries.
- No new database migration, hidden timer/task polling, Karbon/MCP changes, or utilisation/reporting changes. Signed builds check only release metadata in the background when disconnected.
- The loopback channel trusts the user's Windows account and installed companion. It is not a security sandbox against malware already running as that user. Do not expose the port to a network or broaden the allowed origin. Chrome/Edge may ask for local-network/loopback permission; allow only the intended ClockBook origin. Existing screen-lock detection permission must also be enabled.

## Build and deploy (administrator)

1. Apply the changed files to the ClockBook repository (including the hidden `.github` directory). Deploy the web application normally to the existing Railway environment.
2. In the GitHub repository, go to **Actions > Build ClockBook Quick Switch Windows installer > Run workflow**. This compiles .NET 10 WinForms for Windows x64, publishes its self-contained runtime and builds a per-user Inno Setup installer. It also runs automatically for desktop-related changes pushed to main. Web-only changes do not rebuild the executable.
3. Download the resulting `ClockBookQuickSwitch-Windows-x64` artifact for a first install. For a laptop that already has Quick Switch installed, close it from the tray and choose the separate `ClockBookQuickSwitch-FAST-UPDATE-Windows-x64` artifact instead. Extract it and run `ClockBookQuickSwitchUpdate.exe`. This small upgrade contains the companion's own files only. It verifies the previous install path, refuses a downgrade, and checks SHA-256 hashes of every omitted file against the newly built runtime before installing. If the runtime has changed (including security patches) or a dependency is missing or modified, the small installer refuses to install and requests the full version. No files are replaced before these checks. The full installer remains the default for new installations and signed automatic releases. Until signed release setup below is completed, the artifact is unsigned and automatic installation is disabled. Do not distribute unsigned installers to employees or bypass Windows security controls.
4. Apply the Railway variables below when signed releases are ready. Until then the legacy static installer path remains supported for a separately verified signed installer.
5. The browser, loopback bridge and updater pin the production origin `https://clockbook.up.railway.app`. If that origin changes, review the exact origin in both browser and companion before compiling. Never use a wildcard.

### Opt-in signed automatic releases and updates

For an IT-approved, internal-only certificate on managed company laptops, see [Internal signing setup](INTERNAL_SIGNING_SETUP.md). Do not deploy trust through the application itself.

Requires a Windows-trusted Authenticode RSA signing certificate and a suitable CI signing mechanism. Trust may be public or established explicitly by the organisation on its managed devices. The included workflow supports a certificate whose private key can be supplied as an exportable PFX; modern hardware-backed or cloud-only signing providers require adapting the signing step. Do not create a self-signed certificate and bypass trust. Protect the main branch and restrict who can edit workflows or release settings.

In GitHub repository **Settings > Secrets and variables > Actions**:

- Secret `CLOCKBOOK_QUICK_SWITCH_SIGNING_PFX_BASE64`: base64 of the suitable signing PFX.
- Secret `CLOCKBOOK_QUICK_SWITCH_SIGNING_PFX_PASSWORD`: PFX password.
- Variable `CLOCKBOOK_QUICK_SWITCH_UPDATE_PUBLIC_KEY`: base64 DER RSA SubjectPublicKeyInfo from the approved certificate. This is public, not the private key. Keep the approved key stable through updates; a different signing key requires a new trusted manual bootstrap.
- Variable `CLOCKBOOK_QUICK_SWITCH_SIGNED_BUILD`: `1` for signed pilot artifacts without release publication.
- Variable `CLOCKBOOK_QUICK_SWITCH_PUBLISH_SIGNED`: `1` only after signing is configured and the pilot is approved.

The script checks the public-key pin, signs the native executable and installer, verifies both Authenticode signatures, then signs a manifest binding version, exact byte count and SHA-256. The release job publishes the installer and signed manifest as a versioned GitHub Release only after checks succeed. Published files are never overwritten by the workflow. The version is 1.1.<workflow run number>.

In Railway set:
- `CLOCKBOOK_QUICK_SWITCH_RELEASE_REPO` = the exact GitHub owner/repository.
- If the repo is private, `CLOCKBOOK_QUICK_SWITCH_RELEASE_READ_TOKEN` = fine-grained GitHub token limited to that repository with read-only Contents permission. Do not put the token in the frontend, installer, GitHub files or logs.
- Keep `CLOCKBOOK_QUICK_SWITCH_DISABLED` unset or 0.

The web download button then serves the latest stable desktop release through the existing installer endpoint. A signed bootstrap installer containing the approved public pin must be installed once. The old unsigned pilot cannot activate automatic updates by itself. Subsequent signed builds check for a higher version when the launcher is hidden and disconnected; installation is deferred while paired or busy, and the companion relaunches afterward. The tray also includes Check for updates. The updater verifies the pinned-key signature, version, length, SHA-256 and Windows Authenticode publisher trust before launching a silent per-user upgrade. It does not change browser consent or timer state. Failure leaves the installed version untouched. Automatic update does not require GitHub credentials on a user's computer.

Use `CLOCKBOOK_QUICK_SWITCH_DISABLED=1` in Railway to stop new release downloads and existing Quick Switch actions. Revoke a compromised signing key immediately and require a new trusted bootstrap; never publish a different key silently.

## Employee setup

- Open ClockBook and sign in normally. In the top bar, choose **Quick Switch**, download the installer and run it once.
- In Windows system tray, right-click the companion icon and choose **Pair browser**. Copy the one-time code and paste it in the ClockBook setup dialog; select **Connect companion**. If requested, allow access to the local computer from the ClockBook site. Close the setup dialog. Quick Switch reuses ClockBook’s existing screen-lock permission; it does not request it separately.
- Press **Ctrl + Alt + Space** from another app. Search a client or task, use the arrows to select, and press Enter, or click the task action. After a confirmed action, Quick Switch stays open and refreshes the actual current timer. Press Escape or the opening shortcut again to hide it. Ctrl + Alt + X is a dedicated global hide shortcut when Windows can register it. Hiding never pauses the timer; once an action is sent, the window waits for confirmation. The tray menu supports changing an occupied shortcut, disconnecting, opening the window and exiting.
- Browser must remain open and active as a session (it may be minimised or in a background tab). A browser that freezes or throttles the ClockBook tab so much that its normal heartbeat is stale will fail closed. Do not change existing browser safeguards to force it to work.

## Pilot acceptance tests on Windows (required before wider rollout)

- Install as a standard user, no extra login; check start-on-login preference, no initial window flash, only one companion instance and no exposed network listener.
- Verify pairing success, wrong/expired/replayed code, same-tab reload (twice to verify rotation), wrong/replayed reconnect key, explicit disconnect, second browser tab, unexpected web origin, disconnected browser, logout, workspace switch, offline and revoked idle-detection permission. Use only the production HTTPS origin with a pilot account.
- Test Windows 100%, 125%, 150%, 175%, 200% and mixed monitor DPI. Check the launcher, pairing dialog, shortcut settings, visible rows, button text, search label and blocked-task message for clipping.
- Test Chrome and Edge minimised/background for at least 15 minutes, then invoke the shortcut. Test shortcut conflict, customised binding, keyboard navigation (including tab/shift-tab), search text, running timer Pause, most recent paused task Resume, start today's task, blocked previous-day or starting metric, and exact task ownership for all user types.
- Compare timer segments and audit events in ClockBook after Start, Pause, Resume and switch; try rapid Enter/double click and simultaneous browser/companion Start. Check that idle refreshes do not flicker, a click during refresh is performed at most once if the task and action still match, and the window stays open showing the confirmed timer. Test both hide shortcuts without pausing the timer. Check only one active timer, no retrospective entry and no duplicated events.
- Verify existing away/recovery and lock/suspend behaviour, including network loss during an action. Lock Windows, unlock and invoke Quick Switch: a still-connected signed-in browser must reload fresh tasks without another pairing. New pairing and writes must be blocked while locked; expired/revoked sessions still require pairing. No successful confirmation after timeout; check authoritative browser state before retrying.
- Test focus restoration in Excel, Outlook and browser windows; Windows foreground rules may prevent activation in some cases. Test two monitors, drag the window edges/corners to resize and confirm size and position survive reopening/restart, disconnecting a monitor and changing scale.
- Test a fast upgrade from an existing compatible full install, including settings and startup preservation. Confirm it refuses a missing installation, mismatched or missing runtime file, or a newer installed app. It must not replace any app files on refusal. Check the two artifact download sizes in Actions.
- Check uninstall stops/removes application and startup registration; test reinstallation/update. Review SmartScreen and signature trust without bypassing controls. Test a signed bootstrap followed by a newer signed release, while connected and disconnected, with corrupt or untrusted manifests, offline, and after changing shortcut/startup settings.

## Development tests

`node --test frontend/test/quick-switch.test.mjs` verifies the employee-only display/search and strict protocol.
`PYTHONPATH=backend pytest -q tests/test_quick_switch.py tests/test_daily_resume_guard.py tests/test_invariants.py tests/test_single_active_instance.py` verifies the new restricted transition and existing timer invariants.
`cd frontend && npm ci && npm run build` verifies the production frontend.
`dotnet run --project desktop/BridgeChecks/BridgeChecks.csproj` exercises the actual local WebSocket pairing, origin and one-use restrictions (requires .NET 10 and an unused loopback port).
`dotnet run --project desktop/UpdateChecks/UpdateChecks.csproj` verifies signed update manifest rejection for tampering, unapproved keys, downgrades, wrong sizes and malformed input.
Windows build, signing, installation and end-to-end native acceptance checks are deliberately separate from source tests and must be performed before distribution.
