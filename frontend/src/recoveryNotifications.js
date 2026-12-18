// This policy controls delivery only. It must never modify recovery windows,
// elapsed time, the 10-minute threshold, snooze or timer state.
export const RECOVERY_REPEAT_OPTIONS = [0, 1, 2, 5, 10];
export const validRecoveryRepeat = minutes => Number.isInteger(minutes) && RECOVERY_REPEAT_OPTIONS.includes(minutes);

// Retain the historic silent browser mirror for employees using Slack; the
// workspace repeat preference only changes the browser notification channel.
export function recoveryRepeatDelivery(channel, minutes) {
  if (channel === "slack") return {intervalMs:60000, silent:true, renotify:false};
  if (!validRecoveryRepeat(minutes) || minutes === 0) return null;
  return {intervalMs:minutes*60000, silent:false, renotify:true};
}

export function recoveryNotificationOptions(body, {silent=false,renotify=false}={}) {
  return {body,tag:"clockbook-no-track-alert",requireInteraction:true,silent,renotify};
}

export function canRepeatRecoveryNotification({alert,now,snoozeUntil,screenLocked,running,sessionCurrent}) {
  return !!(sessionCurrent && alert && !alert.until && !screenLocked && !running && !(snoozeUntil>now));
}
