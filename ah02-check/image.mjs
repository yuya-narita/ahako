export function inspectHeader(name,bytes){
  if(bytes.length<12||bytes.length>32*1024*1024)throw Error('画像1枚の上限は32 MiBです。形式と容量を確認してください。 '+name);
  const ext=name.split('.').pop().toLowerCase();
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const tag=(i,n)=>String.fromCharCode(...bytes.subarray(i,i+n));
  let w,h,type;
  if(tag(0,8)==='\x89PNG\r\n\x1a\n'&&tag(12,4)==='IHDR'){
    type='png';w=view.getUint32(16);h=view.getUint32(20);
  }else if(view.getUint16(0)===0xffd8){
    type='jpeg';
    let i=2;
    while(i+8<bytes.length&&bytes[i]===255){
      while(bytes[i]===255)i++;
      const mark=bytes[i++],length=view.getUint16(i);
      if(length<2||mark===218)break;
      if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(mark)){
        w=view.getUint16(i+5);h=view.getUint16(i+3);break;
      }
      i+=length;
    }
  }else if(tag(0,4)==='RIFF'&&tag(8,4)==='WEBP'){
    type='webp';
    switch(tag(12,4)){
      case 'VP8X':w=1+(view.getUint32(24,true)&0xffffff);h=1+(view.getUint32(26,true)>>>8);break;
      case 'VP8L':{const n=view.getUint32(21,true);w=1+(n&16383);h=1+((n>>>14)&16383);break;}
      case 'VP8 ':w=view.getUint16(26,true)&16383;h=view.getUint16(28,true)&16383;break;
    }
  }
  if(!type||type!==(ext==='jpg'?'jpeg':ext)||!(w>0&&h>0)||w*h>20000000||Math.max(w,h)>16384)throw Error('画像形式または寸法を確認してください。 '+name);
  return {width:w,height:h,type};
}
