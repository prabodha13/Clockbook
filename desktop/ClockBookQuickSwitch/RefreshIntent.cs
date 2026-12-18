namespace ClockBookQuickSwitch;

internal sealed record TaskRow(string id, string client, string name, string status, long elapsed, bool blocked, string reason)
{
    public string Action => blocked ? "Open ClockBook" : status == "running" ? "Pause" : status == "paused" ? "Resume" : "Start";
    public override string ToString() => $"{name} | {client} • {Action}";
}
// A click during a background read can be submitted once, only if the displayed
// task/action and running task still agree with the freshly returned snapshot.
internal sealed record RefreshIntent(TaskRow Target, TaskRow? Running, bool PauseButton)
{
    internal bool Matches(TaskRow? target, TaskRow? running) =>
        target is not null && !target.blocked && !Target.blocked &&
        target.id == Target.id && target.status == Target.status &&
        target.name == Target.name && target.client == Target.client &&
        // An updated elapsed running timer is normal; a changed task or action is not.
        running?.id == Running?.id && running?.status == Running?.status;
}
