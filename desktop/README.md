# ClockBook Quick Switch (Windows pilot)

This is an optional, per-user native Windows companion for the **existing** ClockBook browser application. Its only timer actions are Start, Pause, Resume and atomic Switch. The companion cannot track time without the signed-in browser, and cannot submit, edit, create, recover, delete or reassign tasks.

## Architecture and security

- Uses existing browser state and guards (active instance, idle detector permission, screen lock, away, recovery, pending forms and pending timer action).
- The companion listens only on IPv4 loopback; the exact production ClockBook HTTPS origin is pinned in both implementations. No browser token or session ID is transmitted or persisted. Pairing is explicit, single-connection, with a one-use 256-bit random code expiring in two minutes. Re-pair after a page reload, logout, workspace/view change, browser close, network loss, OS lock/suspend or companion restart. No service, extension, admin privileges, activity monitoring or global key logging.
- The desktop receives a bounded, personal-only snapshot on demand, not the browser's full API response. Snapshots are cleared on window close/disconnect and never written to disk. Only shortcut and position are persisted locally. Timer display is based on confirmed segments, not an independent recording engine.
- Browser requests use existing authenticated API transport; every action is revalidated against fresh tasks, expected task state and active timer state. The backend requires a live instance-bound session heartbeat, same-tenant strict ownership, today's scheduled todo or active/paused state, and the exact previously observed segment identifiers. The existing backend Start transaction pauses a prior timer and starts the new one atomically, retaining current prior-day, starting-count and audit rules. A failed or unknown result never auto-retries.
- No new database migration, background API polling when the window is hidden, Karbon/MCP changes, or utilisation/reporting changes.
- The loopback channel trusts the user's Windows account and installed companion. It is not a security sandbox against malware already running as that user. Do not expose the port to a network or broaden the allowed origin. Chrome/Edge may ask for local-network/loopback permission; allow only the intended ClockBook origin. Existing screen-lock detection permission must also be enabled.

## Build and deploy (administrator)

1. Apply the changed files to the ClockBook repository (including the hidden `.github` directory). Deploy the web application normally to the existing Railway environment.
2. In the GitHub repository, go to **Actions > Build ClockBook Quick Switch Windows installer > Run workflow**. This compiles .NET 10 WinForms for Windows x64, publishes its self-contained runtime and builds a per-user Inno Setup installer. This workflow is manual and does not deploy automatically.
3. Download the resulting `ClockBookQuickSwitch-Windows-x64` artifact. Inspect the build logs and malware scan the output. The workflow currently creates an **unsigned** installer; for team rollout, use your organisation's Authenticode code-signing certificate to sign the companion executable before packaging and then sign the installer. Verify signatures and recalculate SHA-256 after signing. Never instruct employees to bypass SmartScreen or security controls.
4. Test the installer on a Windows 11 pilot computer. Only after the pilot is approved, put the verified installer at exactly `frontend/public/quick-switch/ClockBookQuickSwitchSetup.exe` and deploy the normal Railway build again. The ClockBook Quick Switch setup will show **Download for Windows** only when that file is available. The installer is a public binary with no organisation credentials or user data.
5. If your site runs at a different origin than `https://clockbook.up.railway.app`, update the exact origin in BOTH `frontend/src/QuickSwitch.jsx` and `desktop/ClockBookQuickSwitch/Program.cs` before compiling. Never use a wildcard.

The installer currently targets Windows x64, optionally starts at Windows sign-in and does not automatically update. A new release requires distributing a new signed installer. No signing keys are included. Disable timer actions and the download immediately with Railway environment variable `CLOCKBOOK_QUICK_SWITCH_DISABLED=1`; remove the published download binary as well if withdrawing distribution.

## Employee setup

- Open ClockBook and sign in normally. In the top bar, choose **Quick Switch**, download the installer and run it once.
- In Windows system tray, right-click the companion icon and choose **Pair browser**. Copy the one-time code and paste it in the ClockBook setup dialog; select **Connect companion**. If requested, allow access to the local computer from the ClockBook site. Enable existing screen-lock detection if not already enabled and close the setup dialog.
- Press **Ctrl + Alt + Space** from another app. Search a client or task, use the arrows to select, and press Enter, or click the task action. Escape closes without dispatching an action; once an action is sent, the window waits for confirmation. The tray menu supports changing an occupied shortcut, disconnecting, opening the window and exiting.
- Browser must remain open and active as a session (it may be minimised or in a background tab). A browser that freezes or throttles the ClockBook tab so much that its normal heartbeat is stale will fail closed. Do not change existing browser safeguards to force it to work.

## Pilot acceptance tests on Windows (required before wider rollout)

- Install as a standard user, no extra login; check start-on-login preference, no initial window flash, only one companion instance and no exposed network listener.
- Verify pairing success, wrong/expired/replayed code, second browser tab, unexpected web origin, disconnected browser, logout, workspace switch, offline and revoked idle-detection permission. Use only the production HTTPS origin with a pilot account.
- Test Chrome and Edge minimised/background for at least 15 minutes, then invoke the shortcut. Test shortcut conflict, customised binding, keyboard navigation (including tab/shift-tab), search text, running timer Pause, most recent paused task Resume, start today's task, blocked previous-day or starting metric, and exact task ownership for all user types.
- Compare timer segments and audit events in ClockBook after Start, Pause, Resume and switch; try rapid Enter/double click and simultaneous browser/companion Start. Check only one active timer, no retrospective entry and no duplicated events.
- Verify existing away/recovery and lock/suspend behaviour, including network loss during an action. No successful confirmation after timeout; check authoritative browser state before retrying.
- Test focus restoration in Excel, Outlook and browser windows; Windows foreground rules may prevent activation in some cases. Test two monitors, moving and saving position, disconnecting a monitor and changing scale.
- Check uninstall stops/removes application and startup registration; test reinstallation/update. Review SmartScreen and signature trust without bypassing controls.

## Development tests

`node --test frontend/test/quick-switch.test.mjs` verifies the employee-only display/search and strict protocol.
`PYTHONPATH=backend pytest -q tests/test_quick_switch.py tests/test_daily_resume_guard.py tests/test_invariants.py tests/test_single_active_instance.py` verifies the new restricted transition and existing timer invariants.
`cd frontend && npm ci && npm run build` verifies the production frontend.
`dotnet run --project desktop/BridgeChecks/BridgeChecks.csproj` exercises the actual local WebSocket pairing, origin and one-use restrictions (requires .NET 10 and an unused loopback port).
Windows build, signing, installation and end-to-end native acceptance checks are deliberately separate from source tests and must be performed before distribution.
