import { NextResponse } from 'next/server';
export const runtime='nodejs';
export async function GET(req:Request){
 const id=new URL(req.url).searchParams.get('id')||'';
 if(!/^[0-9a-f-]{36}$/i.test(id))return NextResponse.json({error:'Invalid payment ID.'},{status:400});
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return NextResponse.json({error:'Payment status not configured.'},{status:503});
 const r=await fetch(url+'/rest/v1/payment_reviews?id=eq.'+encodeURIComponent(id)+'&select=id,status,reviewed_at',{headers:{apikey:key,Authorization:'Bearer '+key}});
 if(!r.ok)return NextResponse.json({error:'Could not read payment status.'},{status:502});
 const rows=await r.json(); if(!rows.length)return NextResponse.json({error:'Payment not found.'},{status:404});
 return NextResponse.json(rows[0]);
}