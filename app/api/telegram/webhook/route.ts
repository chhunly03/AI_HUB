import { NextResponse } from 'next/server';
export const runtime='nodejs';
export async function POST(req:Request){
 const secret=process.env.TELEGRAM_WEBHOOK_SECRET;
 if(!secret||req.headers.get('x-telegram-bot-api-secret-token')!==secret)return NextResponse.json({error:'Unauthorized'},{status:401});
 const token=process.env.TELEGRAM_TOKEN, group=process.env.TELEGRAM_CHAT_ID, admin=process.env.TELEGRAM_ADMIN_USER_ID;
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!token||!group||!admin||!url||!key)return NextResponse.json({error:'Review configuration missing.'},{status:503});
 const update=await req.json(), q=update.callback_query;
 if(!q)return NextResponse.json({ok:true});
 const msg=q.message, parts=String(q.data||'').split(':'), action=parts[1], id=parts[2];
 const authorized=String(msg?.chat?.id)===group&&String(q.from?.id)===admin&&parts[0]==='pay'&&['approve','reject'].includes(action)&&/^[0-9a-f-]{36}$/i.test(id||'');
 const answer=async(text:string,show_alert=false)=>fetch('https://api.telegram.org/bot'+token+'/answerCallbackQuery',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({callback_query_id:q.id,text,show_alert})});
 if(!authorized){await answer('You are not authorized to review this payment.',true);return NextResponse.json({ok:true});}
 const status=action==='approve'?'approved':'rejected';
 const r=await fetch(url+'/rest/v1/payment_reviews?id=eq.'+encodeURIComponent(id)+'&status=eq.pending',{method:'PATCH',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({status,reviewed_by_telegram_id:String(q.from.id),reviewed_at:new Date().toISOString()})});
 const rows=await r.json();
 if(!r.ok||!Array.isArray(rows)||rows.length===0){await answer('No update made: payment may already be reviewed.',true);return NextResponse.json({error:'Payment not updated.'},{status:409});}
 const caption=String(msg.caption||'').replace(/Status: .*/, 'Status: '+status.toUpperCase()+' by administrator');
 await fetch('https://api.telegram.org/bot'+token+'/editMessageCaption',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:group,message_id:msg.message_id,caption,reply_markup:{inline_keyboard:[]}})});
 await answer(status==='approved'?'Approved. Website status updated.':'Rejected. Website status updated.');
 return NextResponse.json({ok:true,paymentId:id,status});
}