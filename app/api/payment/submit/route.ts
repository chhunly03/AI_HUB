import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  const token=process.env.TELEGRAM_TOKEN, chatId=process.env.TELEGRAM_CHAT_ID;
  const url=process.env.SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const auth=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
  if(!token||!chatId||!url||!key||!anon||!auth) return NextResponse.json({error:'Payment review is not configured.'},{status:503});
  try {
    const form=await req.formData();
    const customer=String(form.get('customer')||'').trim().slice(0,80);
    const transactionId=String(form.get('transactionId')||'').trim().slice(0,100);
    const receipt=form.get('receipt');
    if(!customer||!transactionId||!(receipt instanceof File)) return NextResponse.json({error:'Enter name, transaction reference and receipt image.'},{status:400});
    if(!['image/jpeg','image/png','image/webp'].includes(receipt.type)||receipt.size>5*1024*1024) return NextResponse.json({error:'Receipt must be JPG, PNG or WEBP and under 5 MB.'},{status:400});
    const who=await fetch(url+'/auth/v1/user',{headers:{apikey:anon,Authorization:'Bearer '+auth}});
    if(!who.ok)return NextResponse.json({error:'Please sign in before submitting payment.'},{status:401});
    const user=await who.json();
    const paymentId=randomUUID();
    const saved=await fetch(url+'/rest/v1/payment_reviews',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify([{id:paymentId,user_id:user.id,customer_name:customer,transaction_reference:transactionId,amount:2,currency:'USD',status:'pending'}])});
    if(!saved.ok){console.error(await saved.text());return NextResponse.json({error:'Could not save payment status.'},{status:503});}
    const caption=['🧾 AI_HUB PAYMENT REVIEW REQUEST','', 'Customer: '+customer,'Transaction reference: '+transactionId,'Payment ID: '+paymentId,'Plan: $2 monthly subscription','Status: Awaiting administrator verification','','Check the actual bank transaction before choosing an action.'].join('\n');
    const keyboard={inline_keyboard:[[{text:'✅ Approve payment',callback_data:'pay:approve:'+paymentId},{text:'❌ Reject payment',callback_data:'pay:reject:'+paymentId}]]};
    const body=new FormData(); body.set('chat_id',chatId); body.set('photo',new Blob([await receipt.arrayBuffer()],{type:receipt.type}),receipt.name||'receipt'); body.set('caption',caption); body.set('reply_markup',JSON.stringify(keyboard));
    const sent=await fetch('https://api.telegram.org/bot'+token+'/sendPhoto',{method:'POST',body}); const result=await sent.json();
    if(!sent.ok||!result.ok){console.error(result);await fetch(url+'/rest/v1/payment_reviews?id=eq.'+paymentId,{method:'DELETE',headers:{apikey:key,Authorization:'Bearer '+key}});return NextResponse.json({error:'Could not send receipt to Telegram. Your submission was not saved; please try again.'},{status:502});}
    return NextResponse.json({success:true,paymentId,message:'Receipt sent for review.'});
  } catch(e){console.error(e);return NextResponse.json({error:'Payment submission failed.'},{status:500});}
}