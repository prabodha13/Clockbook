export function parseHolidayCSV(input){
  const rows=[];let row=[],field="",quoted=false,closed=false;
  const push=()=>{row.push(field.trim());field="";closed=false;};
  const line=()=>{push();if(row.some(Boolean))rows.push(row);row=[];};
  const s=input.replace(/^\uFEFF/,"");
  for(let i=0;i<s.length;i++){const c=s[i];if(quoted){if(c==='"'){if(s[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;}else if(c===','){push();}else if(c==='\n'||c==='\r'){if(c==='\r'&&s[i+1]==='\n')i++;line();}else if(c==='"'&&!field&&!closed){quoted=true;}else if(closed&&c.trim()){throw Error("Invalid CSV quoting");}else field+=c;}
  if(quoted)throw Error("Unclosed CSV quote");line();
  if(rows.shift()?.map(x=>x.toLowerCase()).join(",")!=="date,name,duration")throw Error("Expected CSV header: date,name,duration");
  if(rows.length>500)throw Error("Import at most 500 holidays");
  return rows.map(r=>{if(r.length!==3||!/^\d{4}-\d{2}-\d{2}$/.test(r[0])||!r[1]||!["full","am","pm"].includes(r[2].toLowerCase()))throw Error("Invalid CSV row: "+r.join(", "));return {date:r[0],name:r[1],duration:r[2].toLowerCase()};});
}
export function holidayCSV(rows){
  const quote=s=>'"'+String(s).replace(/^[=+\-@\t\r]/,"'$&").replace(/"/g,'""')+'"';
  return "date,name,duration\r\n"+rows.map(r=>[r.date,quote(r.name),r.duration].join(",")).join("\r\n");
}
