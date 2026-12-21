import assert from "node:assert/strict";
import {parseHolidayCSV,holidayCSV} from "../src/workScheduleCsv.js";
const rows=[{date:"2027-01-01",name:'Office, "New year"',duration:"full"},{date:"2027-04-13",name:"Closure",duration:"pm"}];
assert.deepEqual(parseHolidayCSV(holidayCSV(rows)),rows);
assert.throws(()=>parseHolidayCSV("name,wrong\nTest,hello"));
assert.throws(()=>parseHolidayCSV("date,name,duration\n2027-01-01,x,unknown"));
assert.throws(()=>parseHolidayCSV('date,name,duration\n2027-01-01,"oops,full'));
assert.match(holidayCSV([{date:"2027-01-01",name:"=HYPERLINK(1)",duration:"full"}]),/"'=HYPERLINK/);
console.log("PASS: CSV roundtrip, quotes, malformed rows, formula injection escaping");
