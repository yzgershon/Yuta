export type AppName = 'Messages'|'WhatsApp'|'Gmail';
export type Sample = {
  id:string; kind:'code'|'chat'|'mail'; app:AppName; sender:string; title:string;
  body:string; time:string; label:string; detail:string; code?:string; address?:string; paragraphs?:string[];
};

// Invented messages only. No notification listener or account connector is used here.
export const samples:Sample[]=[
  {id:'verification', kind:'code', app:'Messages', sender:'Northline', title:'Sign-in code',
   body:'Your Northline verification code is 048216. It expires in 10 minutes.', code:'048216', time:'9:41',
   label:'Verification code', detail:'Copy all six digits in one click, including the leading zero.'},
  {id:'messages',kind:'chat',app:'Messages',sender:'Maya Chen',title:'Maya Chen',
   body:'Want me to save you a seat?',time:'9:42',label:'Text message',detail:'Reply from the notch or click the message to open Maya’s conversation in Messages.'},
  {id:'whatsapp',kind:'chat',app:'WhatsApp',sender:'Leo Park',title:'Leo Park',
   body:'I’m at the courts. Are you close?',time:'9:43',label:'WhatsApp message',detail:'Reply here or click the message to open Leo’s WhatsApp chat.'},
  {id:'email',kind:'mail',app:'Gmail',sender:'Nina Patel',title:'Friday’s final proofs',address:'nina@example.com',
   body:'The final layouts are ready for your review.',time:'9:44',label:'Important email',detail:'Click the subject to open this exact email in Gmail.',
   paragraphs:['Hi,','The final layouts are ready for your review. I moved the cover photo to the first page and kept both versions of the closing spread.','Can you send me your pick before Friday?','Nina']}
];
