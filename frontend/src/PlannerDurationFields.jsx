// Both task forms use the same bounded hours/minutes input and payload conversion.
export default function PlannerDurationFields({id,value,onChange,disabled=false}){
  return <div className="cb-field ww-duration-field"><div className="cb-label" id={id+'-label'}>Estimated duration (optional)</div><div className="ww-duration-inputs" role="group" aria-labelledby={id+'-label'}>
    <label><input className="cb-input" id={id+'-hours'} type="number" min="0" max="24" step="1" placeholder="0" value={value.hours} onChange={e=>onChange({...value,hours:e.target.value})} disabled={disabled}/><small>Hours</small></label>
    <label><input className="cb-input" id={id+'-minutes'} type="number" min="0" max="59" step="1" placeholder="0" value={value.minutes} onChange={e=>onChange({...value,minutes:e.target.value})} disabled={disabled}/><small>Minutes</small></label>
  </div></div>;
}
