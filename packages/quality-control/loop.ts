export type Candidate<T>={value:T,score:number,critical:string[]};
export function isBetter<T>(a:Candidate<T>,b:Candidate<T>){return a.critical.length<b.critical.length||(a.critical.length===b.critical.length&&a.score>b.score);}
export async function repairLoop<T>(initial:Candidate<T>,threshold:number,maxRounds:number,repair:(best:Candidate<T>,round:number)=>Promise<Candidate<T>|null>){
 let best=initial,rounds=0;const history=[{round:0,score:initial.score,critical:initial.critical.length,accepted:true}];let failure:string|null=null;
 for(let round=1;round<=Math.min(3,maxRounds);round++){if(best.score>=threshold&&!best.critical.length)break;rounds=round;try{const next=await repair(best,round);if(!next)break;const accepted=isBetter(next,best);history.push({round,score:next.score,critical:next.critical.length,accepted});if(accepted)best=next;}catch(e){failure=String(e);break;}}
 return {best,rounds,history,failure};
}
