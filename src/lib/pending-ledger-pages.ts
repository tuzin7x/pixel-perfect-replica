type TimestampColumn="created_at"|"scheduled_at";

/** Traverse a pending ledger while settlement removes rows from its result set.
 * The exact database timestamp (including microseconds) and ID form the cursor;
 * a fixed cutoff excludes later records. Offset pagination would skip rows.
 */
export async function* pendingLedgerPages<T extends {id:string}>(
  query:()=>any,
  timestamp:TimestampColumn,
  cutoff=new Date().toISOString(),
  pageSize=250,
):AsyncGenerator<T[]>{
  if(!Number.isInteger(pageSize)||pageSize<1||pageSize>1000||!Number.isFinite(Date.parse(cutoff)))
    throw new Error("Configuração de paginação de pendências inválida.");
  let cursorTime:string|null=null,cursorId:string|null=null;
  while(true){
    let page=query().lte(timestamp,cutoff)
      .order(timestamp,{ascending:true}).order("id",{ascending:true}).limit(pageSize);
    if(cursorTime!==null){
      // PostgREST quoted literals escape commas/parentheses in values rather
      // than allowing a cursor to become part of the filter expression.
      const time=JSON.stringify(cursorTime),id=JSON.stringify(cursorId);
      page=page.or(`${timestamp}.gt.${time},and(${timestamp}.eq.${time},id.gt.${id})`);
    }
    const {data,error}=await page;
    if(error)throw error;
    const rows:T[]=data??[];
    if(!rows.length)return;
    const last=rows[rows.length-1] as T&Record<TimestampColumn,unknown>;
    const time=last[timestamp];
    if(typeof time!=="string"||!Number.isFinite(Date.parse(time))||
      typeof last.id!=="string"||!last.id||
      (cursorTime===time&&cursorId===last.id))
      throw new Error("Cursor de pendências inválido ou sem avanço.");
    // Capture before yielding: updates may remove these rows from pending.
    cursorTime=time;cursorId=last.id;
    yield rows;
    // A server-side row cap can return fewer rows than requested. Only an
    // empty page establishes exhaustion; a short page still advances.
  }
}
