export function holidayDateLabel(value, {weekday=false}={}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value||"")) return value||"";
  const date=new Date(value+"T12:00:00Z");
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC",...(weekday?{weekday:"long"}:{})}).format(date);
}
export function holidayRelativeLabel(date,today,workingDays) {
  if(date===today) return "Today";
  const delta=(Date.parse(date+"T00:00:00Z")-Date.parse(today+"T00:00:00Z"))/86400000;
  if(delta===1) return "Tomorrow";
  if(workingDays>0) return workingDays+" working "+(workingDays===1?"day":"days")+" away";
  return "Upcoming";
}
export function nextHolidayDate(dates,today) {
  return dates.filter(date=>date>=today).sort()[0]||null;
}
