// Interior mounted to the camera. Leave the center clear for the runway and sight.
export function drawCockpit(ctx,w,h,state) {
  ctx.save();
  const metal = ctx.createLinearGradient(0,h*.77,0,h);
  metal.addColorStop(0,'#445460'); metal.addColorStop(.25,'#23313c'); metal.addColorStop(1,'#0a101a');
  for (const sign of [-1,1]) {
    ctx.save();
    ctx.translate(sign===1?0:w,0); ctx.scale(sign,1);
    ctx.beginPath(); ctx.moveTo(w*.15,0); ctx.lineTo(-8,h*.63);
    ctx.strokeStyle='#101824';ctx.lineWidth=19;ctx.stroke();
    ctx.strokeStyle='#596471';ctx.lineWidth=11;ctx.stroke();
    ctx.strokeStyle='#ffca83';ctx.lineWidth=1.3;ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath();ctx.moveTo(0,h*.83);ctx.lineTo(w*.32,h*.81);
  ctx.quadraticCurveTo(w*.50,h*.74,w*.68,h*.81);ctx.lineTo(w,h*.83);
  ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.closePath();
  ctx.fillStyle=metal;ctx.fill();ctx.strokeStyle='#0c141f';ctx.lineWidth=9;ctx.stroke();
  ctx.strokeStyle='#c3a275';ctx.lineWidth=1.6;ctx.stroke();
  ctx.fillStyle='#080e19';ctx.fillRect(0,0,w,10);
  if (w>=940 && h>=570) {
    const dial = (x,label,value,ratio) => {
      const r=Math.min(45,h*.064,w*.04);
      ctx.save();ctx.translate(x,h-69);
      ctx.fillStyle='#0b141e';ctx.strokeStyle='#80929a';ctx.lineWidth=3;
      ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.fill();ctx.stroke();
      for(let i=0;i<=24;i++) {
        ctx.save();ctx.rotate((i/24-.5)*4.6);
        ctx.fillStyle=i>21?'#ff966a':'#ffdb9b';
        ctx.fillRect(-.8,-r+5,1.6,i%4===0?8:4);
        ctx.restore();
      }
      ctx.textAlign='center';ctx.fillStyle='#ffdf9e';ctx.font='bold 10px monospace';
      ctx.fillText(label,0,r*.65);ctx.fillText(value,0,r*.39);
      ctx.rotate((Math.min(1,Math.max(0,ratio))-.5)*4.6);
      ctx.fillRect(-1.4,-r+10,2.8,r-7);ctx.restore();
    };
    dial(w*.5-133,'IAS · KT',Math.round(state.speed*1.94384),state.speed/84);
    dial(w*.5+133,'VS · M/S',state.verticalSpeed.toFixed(1),.5+state.verticalSpeed/30);
  }
  ctx.restore();
}
