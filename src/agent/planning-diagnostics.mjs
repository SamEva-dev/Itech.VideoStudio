// Closed vocabulary only: never return model output or user-provided data.
export function planningFailure(reason){
 switch(reason){
  case 'unauthored_route':return 'plan_unauthored_route';
  case 'unauthored_value':return 'plan_unauthored_value';
  case 'context_plan':return 'plan_context_invalid';
  case 'invalid_source':return 'plan_source_invalid';
  default:return 'plan_response_invalid';
 }
}
