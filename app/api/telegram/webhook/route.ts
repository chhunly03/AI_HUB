import { NextResponse } from 'next/server';
export const runtime='nodejs';
export async function POST(req:Request){
 const secret=process.env.TELEGRAM_WEBHOOK_SECRET;
 if(!secret||req.headers.get('x-telegram-bot-api-secret-token')!==secret)return NextResponse.json({error:'Unauthorized'},{status:401});
 const token=process.env.TELEGRAM_TOKEN,group=process.env.TELEGRAM_CHAT_ID,url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!token||!group||!url||!key)return NextResponse.json({error:'Review configuration missing.'},{status:503});
 const update=await req.json(),q=update.callback_query;if(!q)return NextResponse.json({ok:true});
 const msg=q.message,parts=String(q.data||'').split(':'),action=parts[1],id=parts[2];
 const valid=String(msg?.chat?.id)===group&&parts[0]==='pay'&&['approve','reject'].includes(action)&&/^[0-9a-f-]{36}$/i.test(id||'');
 const answer=async(text:string,show_alert=false)=>fetch('https://api.telegram.org/bot'+token+'/answerCallbackQuery',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({callback_query_id:q.id,text,show_alert})});
 if(!valid){await answer('Invalid payment action.',true);return NextResponse.json({ok:true});}
 const member=await fetch('https://api.telegram.org/bot'+token+'/getChatMember?chat_id='+encodeURIComponent(group)+'&user_id='+encodeURIComponent(String(q.from.id)));
 const memberData=await member.json();
 if(!member.ok||!memberData.ok||!['creator','administrator'].includes(memberData.result?.status)){await answer('Only Telegram group admins can review payments.',true);return NextResponse.json({ok:true});}
 const r=await fetch(url+'/rest/v1/payment_reviews?id=eq.'+encodeURIComponent(id)+'&status=eq.pending&select=user_id,customer_name',{headers:{apikey:key,Authorization:'Bearer '+key}});
 const rows=await r.json();
 if(!r.ok||!rows.length){await answer('Payment not found or already reviewed.',true);return NextResponse.json({error:'Payment not found.'},{status:404});}
 const payment=rows[0],status=action==='approve'?'approved':'rejected';
 const changed=await fetch(url+'/rest/v1/payment_reviews?id=eq.'+encodeURIComponent(id)+'&status=eq.pending',{method:'PATCH',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({status,reviewed_by_telegram_id:String(q.from.id),reviewed_at:new Date().toISOString()})});
 const changedRows=await changed.json();
 if(!changed.ok||!changedRows.length){await answer('Payment was not updated. It may already be reviewed.',true);return NextResponse.json({error:'Update failed.'},{status:409});}
 const paidUntil=new Date(Date.now()+30*24*60*60*1000).toISOString();
 const entitlement=await fetch(url+'/rest/v1/subscriptions?on_conflict=user_id',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify([{user_id:payment.user_id,status:action==='approve'?'active':'trial',plan:action==='approve'?'premium':'free',paid_until:action==='approve'?paidUntil:null,updated_at:new Date().toISOString()}])});
 if(!entitlement.ok){console.error('Entitlement update failed',await entitlement.text());await answer('Receipt reviewed, but website access update failed. Contact support.',true);return NextResponse.json({error:'Entitlement update failed.'},{status:502});}
 const caption=String(msg.caption||'').replace(/Status: .*/, 'Status: '+status.toUpperCase()+' by administrator');
 await fetch('https://api.telegram.org/bot'+token+'/editMessageCaption',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:group,message_id:msg.message_id,caption,reply_markup:{inline_keyboard:[]}})});
 await answer(action==='approve'?'Approved: premium access enabled for 30 days.':'Rejected: customer remains on free trial.');
 return NextResponse.json({ok:true,paymentId:id,status});
}