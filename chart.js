/* Inspect only matched working points. No telemetry, storage, or remote assets. */
(() => {
  'use strict';
  const palette = ['#087c70','#4567b0','#ba5222','#7947a0','#a33864','#996d0b',
    '#347e9e','#588029','#774638','#4f4672','#17874b','#27435a','#ac3275','#506577'];
  const preferSmall = new Set(['power','node','walden']);
  const logDefault = new Set(['fs','power','walden','node']);
  const metricName = {enob:'ENOB',fs:'采样率',bits:'标称位数'};
  const nf = new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:8,useGrouping:false});
  const count = n => n.toLocaleString('en');
  const number = n => Math.abs(n) < 1e-5 && n !== 0 ? n.toExponential(3) : nf.format(n);
  const el = (tag, cls, text) => {
    const a = document.createElement(tag);
    if (cls) a.className = 'ac-'+cls;
    if (text !== undefined) a.textContent = String(text);
    return a;
  };
  function button(text,fn,cls){
    const b = el('button',cls,text);
    b.type='button';
    b.addEventListener('click',fn);
    return b;
  }
  function select(label,options,initial){
    const a = el('select');
    a.setAttribute('aria-label',label);
    for (const [key,title] of options) a.add(new Option(title,key));
    a.value=initial;
    return a;
  }
  function family(r){
    const a = r.am || {};
    if (a['时间交织']) return '时间交织';
    if (a['ΔΣ']) return 'ΔΣ';
    if (a['混合架构']?.includes('流水线 SAR') || (a.SAR && a['流水线'])) return '流水线 SAR';
    if (a.SAR) return 'SAR';
    if (a['流水线']) return '流水线';
    if (a.Flash) return 'Flash';
    if (a['时间域'] || a.VCO) return '时间域 / VCO';
    return '其他或未标注';
  }

  // A strict improvement on one metric and no deterioration on the other
  // establishes dominance. All ties at a non-dominated coordinate survive.
  function pareto(items,dx,dy){
    const sorted=items.slice().sort((a,b)=>dx*(b.x-a.x)||dy*(b.y-a.y));
    const line=[];
    let best=-Infinity;
    for(const a of sorted){
      const b=line.at(-1);
      if(dy*a.y>best){
        line.push(a); best=dy*a.y; a.front=true;
      }else if(b && a.x===b.x && a.y===b.y){
        a.front=true;
      }
    }
    return line;
  }

  function axisDomain(values,log,steps){
    const f=log?Math.log10:x=>x;
    let lo=Infinity,hi=-Infinity;
    for(const v of values){lo=Math.min(lo,f(v));hi=Math.max(hi,f(v))}
    if(lo===hi){
      const margin=log?0.25:Math.abs(lo)*0.05||1;
      lo-=margin;hi+=margin;
    }
    const pad=(hi-lo)*.043;
    lo-=pad;hi+=pad;
    const ticks=[];
    if(log && hi-lo>=1.5){
      const jump=Math.max(1,Math.ceil((hi-lo)/steps));
      for(let p=Math.ceil(lo/jump)*jump;p<=hi;p+=jump) ticks.push(10**p);
    }else{
      const left=log?10**lo:lo, right=log?10**hi:hi;
      const stride=(right-left)/steps,mag=10**Math.floor(Math.log10(stride));
      const step=[1,2,2.5,5,10].find(n=>n*mag>=stride)*mag;
      const start=Math.ceil(left/step);
      for(let i=0;i<=steps+2;++i){
        const t=Number(((start+i)*step).toPrecision(12));
        if(t>right) break;
        if(!log||t>0) ticks.push(t);
      }
    }
    return {ratio:v=>(f(v)-lo)/(hi-lo),ticks};
  }

  function create({host,cols,value,openPaper,exportPoints}){
    const root=el('section','root'),head=el('div','head'),summary=el('span','summary');
    host.replaceChildren(root);
    root.setAttribute('aria-label','ADC 性能散点图');
    const title=el('h3',null,'工作点分布');
    summary.setAttribute('role','status');
    const exportButton=button('导出 PNG',exportPNG);
    head.append(title,summary,exportButton);
    const tools=el('div','tools'),scales=[];
    const byKey=Object.fromEntries(cols.map(c=>[c[0],c]));
    function axis(letter,initial){
      const box=el('div','axis'), name=el('b',null,letter);
      const key=select(letter+' 轴指标',cols.map(([k,n,u])=>[k,n+' ('+u+')']),initial);
      const scale=select(letter+' 轴刻度',[['lin','线性'],['log','对数']],'lin');
      const goal=select(letter+' 轴优化方向',[['1','越大越好'],['-1','越小越好']],'1');
      const a={key,scale,goal,
        get col(){return byKey[key.value]},
        get log(){return scale.value==='log'},
        get sign(){return Number(goal.value)},
        get text(){return this.col[1]+' ('+this.col[2]+')'+(this.log?' · 对数':'')},
        defaults(){
          scale.value=logDefault.has(key.value)?'log':'lin';
          goal.value=preferSmall.has(key.value)?'-1':'1';
        }};
      a.defaults();
      scales.push(a);box.append(name,key,scale,goal);tools.append(box);
      key.onchange=()=>{a.defaults();refresh()};
      scale.onchange=goal.onchange=refresh;
      return a;
    }
    const X=axis('X','fs'),Y=axis('Y','enob');
    const strip=el('div','strip'), colorBy=select('分组方式',[['arch','按架构分组'],['venue','按来源分组']],'arch');
    colorBy.onchange=()=>{isolate='';refresh()};
    const frontLabel=el('label','check'),frontBox=el('input');
    frontBox.type='checkbox';frontBox.checked=true;
    frontBox.onchange=()=>{draw();updateDetail()};
    frontLabel.append(frontBox,document.createTextNode('显示 Pareto 前沿'));
    const frontSummary=el('span','text');
    strip.append(colorBy,frontLabel,frontSummary);
    const legend=el('div','legend'),middle=el('div','middle'),frame=el('div','frame');
    const canvas=el('canvas','canvas'),hover=el('div','hover'),empty=el('div','empty');
    canvas.tabIndex=0;canvas.setAttribute('role','slider');canvas.setAttribute('aria-label','选中工作点，方向键切换，回车查看论文，空格加入对比');
    canvas.setAttribute('aria-valuemin','1');
    hover.hidden=true;hover.setAttribute('aria-hidden','true');
    frame.append(canvas,hover,empty);
    const panel=el('div','panel'),locationBar=el('div','location'),counter=el('span','counter');
    const previous=button('←',()=>step(-1)),next=button('→',()=>step(1));
    previous.setAttribute('aria-label','上一个工作点');next.setAttribute('aria-label','下一个工作点');
    locationBar.append(previous,counter,next);
    const details=el('div','details');
    details.setAttribute('aria-live','polite');
    const extras=el('div','siblings'),action=el('div','action');
    const open=button('查看论文',()=>{if(chosen)openPaper(chosen.r)}),pin=button('加入对比',()=>toggle(chosen),'primary');
    action.append(open,pin);
    panel.append(locationBar,details,extras,action);
    middle.append(frame,panel);
    const explanation=el('details','explain'),instructions=el('summary',null,'如何读图和选择工作点');
    explanation.append(instructions);
    for(const text of [
      '每个点对应论文中的一个工作点。两轴须同时有值，对数轴还要求数值大于零。缺失值不作零值处理。≈ 表示由 SNDR 折算的 ENOB。',
      '点击图例只看该组，再点一次还原。多标签条目的颜色依次优先显示时间交织、ΔΣ、流水线 SAR、SAR、流水线、Flash、时间域及其余类别。完整标签见论文。',
      '前沿按图中点和两轴选定方向计算。若没有另一点在两个指标上均不差且至少一项更好，该点就位于前沿。相同坐标可对应多组工况，虚线仅引导阅读。',
      '前沿只描述当前样本，未统一信号带宽、输入频率或功耗统计范围。比较不同测试条件和过采样器件时，请结合工作点说明并核对原文。',
      '点击散点查看工况，重复点击可切换重叠点。聚焦图表时用方向键逐点切换，Home 和 End 跳到首尾，回车查看论文，空格加入或移出对比。'
    ]) explanation.append(el('p',null,text));
    const compare=el('div','comparison');
    root.append(head,tools,strip,legend,middle,explanation,compare);

    let rows=[],visible=[],line=[],chosen=null,isolate='',groups=[],positions=[],pins=[];
    let dead=false,hovering=null,raf=0;
    const itemNumber=a=>Math.max(0,a.r.perf?.indexOf(a.p)??0)+1;
    const label=a=>[a.r.v,a.r.y,'#'+a.r.art,'工况 '+itemNumber(a)].join(' · ');
    const metric=(a,k,unit=true)=>{
      const n=value(a.p,k);
      return !Number.isFinite(n)?'—':(k==='enob'&&a.p.calc?'≈':'')+number(n)+(unit?' '+byKey[k][2]:'');
    };
    const pair=a=>[X,Y].map(d=>(metricName[d.key.value]||d.col[1])+' '+metric(a,d.key.value)).join('  ·  ');
    const groupName=r=>colorBy.value==='venue'?(r.v||'未标注来源'):family(r);
    function hideTip(){hover.hidden=true;hovering=null}
    function refresh(){
      hideTip();
      for(const a of scales){
        const other=a===X?Y:X;
        for(const opt of a.key.options)opt.disabled=opt.value===other.key.value;
      }
      const valid=[],counts=new Map();
      let missing=0,excluded=0;
      for(const {r,p} of rows){
        const x=value(p,X.key.value),y=value(p,Y.key.value);
        if(!Number.isFinite(x)||!Number.isFinite(y)){++missing;continue}
        if((X.log&&x<=0)||(Y.log&&y<=0)){++excluded;continue}
        const group=groupName(r);
        counts.set(group,(counts.get(group)||0)+1);
        valid.push({r,p,x,y,group,front:false});
      }
      if(!counts.has(isolate))isolate='';
      groups=Array.from(counts.keys()).sort((a,b)=>counts.get(b)-counts.get(a)||a.localeCompare(b));
      const colors=new Map(groups.map((k,i)=>[k,palette[i%palette.length]]));
      visible=valid.filter(a=>!isolate||a.group===isolate).sort((a,b)=>a.x-b.x||a.y-b.y);
      for(const a of visible)a.color=colors.get(a.group);
      line=pareto(visible,X.sign,Y.sign);
      legend.replaceChildren();
      for(const g of groups){
        const b=button(g+' '+count(counts.get(g)),()=>{
          isolate=isolate===g?'':g;refresh();
          Array.from(legend.children).find(a=>a.dataset.group===g)?.focus({preventScroll:true});
        });
        b.dataset.group=g;b.setAttribute('aria-pressed',String(isolate===g));
        b.title=isolate===g?'显示所有组':'仅显示该组';
        const marker=el('i','dot');marker.style.backgroundColor=colors.get(g);b.prepend(marker);
        if(isolate && isolate!==g)b.classList.add('ac-off');
        legend.append(b);
      }
      chosen=visible.find(a=>a.p===chosen?.p)||visible.find(a=>a.front)||visible[0]||null;
      const n=visible.length;
      summary.textContent='图中 '+count(n)+' / '+count(rows.length)+' 个工作点 · 缺项 '+count(missing)+
        (excluded?' · 非正值 '+excluded:'')+(isolate?' · 其他组 '+count(valid.length-n):'');
      frontSummary.textContent='前沿 '+count(visible.filter(a=>a.front).length)+' 个工作点';
      empty.hidden=!!n;canvas.hidden=panel.hidden=!n;exportButton.disabled=!n;
      middle.classList.toggle('ac-none',!n);
      empty.textContent=rows.length?'当前没有同时满足两轴要求的工作点，请更换指标、刻度或筛选条件。':'当前筛选结果没有性能工作点。';
      draw();updateDetail();updateComparison();
    }


    function draw(){
      if(dead||!visible.length)return;
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(w<100||h<100)return;
      const dpi=Math.max(1.5,Math.min(window.devicePixelRatio||1,3));
      canvas.width=Math.round(w*dpi);canvas.height=Math.round(h*dpi);
      const ctx=canvas.getContext('2d');
      ctx.scale(canvas.width/w,canvas.height/h);
      ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
      const left=w<420?54:76,right=w-23,top=30,bottom=h-55;
      const dx=axisDomain(visible.map(a=>a.x),X.log,Math.max(3,Math.floor((right-left)/(X.log?50:75))));
      const dy=axisDomain(visible.map(a=>a.y),Y.log,Math.max(3,Math.floor((bottom-top)/43)));
      const px=x=>left+dx.ratio(x)*(right-left),py=y=>bottom-dy.ratio(y)*(bottom-top);
      const lineTo=(x,y,x1,y1,color)=>{
        ctx.beginPath();ctx.strokeStyle=color;ctx.moveTo(x,y);ctx.lineTo(x1,y1);ctx.stroke();
      };
      const tick=n=>Math.abs(n)>=1e5||(Math.abs(n)<.001&&n!==0)?
        n.toExponential(2).replace(/\.?0+e/,'e').replace('e+','e'):number(n);
      ctx.font='12px "Segoe UI", sans-serif';ctx.textBaseline='middle';ctx.fillStyle='#50677a';
      ctx.textAlign='right';
      let prior=h+1;
      for(const y of dy.ticks){
        const sy=py(y);
        if(prior-sy<21)continue;
        lineTo(left,sy,right,sy,'#e1eaed');
        ctx.fillText(tick(y),left-7,sy,left-10);prior=sy;
      }
      ctx.textAlign='center';prior=-20;
      for(const x of dx.ticks){
        const sx=px(x);
        if(sx-prior<44)continue;
        lineTo(sx,bottom,sx,top,'#e1eaed');
        ctx.fillText(tick(x),sx,bottom+15,45);prior=sx;
      }
      lineTo(left,top,left,bottom,'#92a8b2');lineTo(left,bottom,right,bottom,'#92a8b2');
      ctx.fillStyle='#203e51';ctx.font='600 13px "Segoe UI","Microsoft YaHei",sans-serif';
      ctx.fillText(X.text,(right+left)/2,h-13,w-10);
      ctx.textAlign='left';ctx.fillText(Y.text,8,12,w-16);
      positions=visible.map(a=>({a,x:px(a.x),y:py(a.y)}));
      const radius=visible.length>500?3:visible.length>80?4:5;
      function circle(x,y,r,color,fill){
        ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
        if(fill){ctx.fillStyle=color;ctx.fill()}
        else{ctx.strokeStyle=color;ctx.stroke()}
      }
      ctx.globalAlpha=visible.length>500 ? 0.58 : 0.78;
      for(const p of positions)circle(p.x,p.y,radius,p.a.color,true);
      ctx.globalAlpha=1;
      if(frontBox.checked){
        ctx.setLineDash([5,4]);ctx.strokeStyle='#172f40';ctx.lineWidth=1.6;ctx.beginPath();
        for(const point of line)ctx.lineTo(px(point.x),py(point.y));
        ctx.stroke();ctx.setLineDash([]);
        for(const a of line)circle(px(a.x),py(a.y),radius+1.5,'#142f40',false);
      }
      for(const p of positions){
        if(pins.some(item=>item.p===p.a.p)){
          ctx.strokeStyle='#996511';ctx.lineWidth=2;ctx.strokeRect(p.x-7,p.y-7,14,14);
        }
      }
      const current=positions.find(item=>item.a===chosen);
      if(current){
        ctx.lineWidth=2;
        circle(current.x,current.y,9,'#fff',false);circle(current.x,current.y,11,'#102e3c',false);
      }
    }
    function exportPNG(){
      if(!visible.length||!canvas.width)return;
      const img=el('canvas'),w=canvas.width,ratio=Math.max(1.5,Math.min(3,w/canvas.clientWidth));
      const entries=groups.filter(g=>!isolate||g===isolate),cw=w/ratio;
      const columns=Math.max(1,Math.floor((cw-16)/118));
      img.width=w;img.height=canvas.height+Math.ceil((96+25*Math.ceil(entries.length/columns))*ratio);
      const c=img.getContext('2d');
      c.fillStyle='#fff';c.fillRect(0,0,img.width,img.height);
      c.drawImage(canvas,0,Math.round(42*ratio));c.scale(ratio,ratio);
      c.fillStyle='#153b47';c.font='600 15px "Segoe UI", "Microsoft YaHei",sans-serif';
      c.fillText('ADC 文献索引 · '+count(visible.length)+' 个工作点',9,24,cw-18);
      c.font='12px "Segoe UI", "Microsoft YaHei",sans-serif';
      entries.forEach((g,i)=>{
        const y=canvas.height/ratio+62+Math.floor(i/columns)*25,x=9+(i%columns)*118;
        c.fillStyle=palette[groups.indexOf(g)%palette.length];c.fillRect(x,y-8,9,9);
        c.fillStyle='#33495c';c.fillText(g,x+14,y,98);
      });
      const directions=['X'+(X.sign>0?'↑':'↓'),'Y'+(Y.sign>0?'↑':'↓')].join(' ');
      c.fillText('圆环选中 · 方框对比'+(frontBox.checked?' · 虚线 Pareto 前沿 '+directions:''),9,img.height/ratio-12,cw-18);
      img.toBlob(blob=>{
        if(!blob)return;
        const link=el('a');link.href=URL.createObjectURL(blob);link.download='ADC-'+X.key.value+'-'+Y.key.value+'.png';
        document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),2000);
      });
    }

    function updateDetail(){
      if(!chosen){details.replaceChildren();extras.replaceChildren();return}
      const a=chosen, idx=visible.indexOf(a);
      counter.textContent=(idx+1)+' / '+count(visible.length);
      previous.disabled=next.disabled=visible.length<2;
      canvas.setAttribute('aria-valuenow',String(idx+1));
      canvas.setAttribute('aria-valuemax',String(visible.length));
      canvas.setAttribute('aria-valuetext',label(a)+' '+pair(a));
      details.replaceChildren(el('div','id',label(a)+(frontBox.checked&&a.front?' · 前沿':'')),
        el('h4',null,a.r.t),el('p','pair',pair(a)));
      const attributes=cols.filter(([k])=>Number.isFinite(value(a.p,k))&&![X.key.value,Y.key.value].includes(k));
      if(attributes.length)details.append(el('p','text',attributes.map(([k,n])=>n+' '+metric(a,k)).join(' · ')));
      const note=[a.p.condition,a.p.source,a.p.note].filter(Boolean).join(' · ');
      if(note)details.append(el('p','text',note));
      extras.replaceChildren();
      const related=visible.filter(v=>v.r===a.r);
      if(related.length>1){
        extras.append(el('span','text','本文其他工况'));
        for(const v of related){
          const b=button('工况 '+itemNumber(v),()=>choose(v));b.disabled=v===a;
          b.title=[pair(v),v.p.condition].filter(Boolean).join(' · ');extras.append(b);
        }
      }
      const included=pins.some(b=>b.p===a.p);
      pin.disabled=!included&&pins.length>=6;
      pin.textContent=included?'移出对比':pin.disabled?'对比已满':'加入对比';
    }
    function choose(a){
      if(!a)return;
      chosen=a;hideTip();draw();updateDetail();
    }
    function step(offset){
      const n=visible.length;
      if(n) choose(visible[(visible.indexOf(chosen)+offset+n)%n]);
    }
    function hit(event){
      const box=canvas.getBoundingClientRect(),x=event.clientX-box.left,y=event.clientY-box.top;
      let min=event.pointerType==='touch'?22:14,selected=null;
      for(const p of positions){
        const dist=Math.hypot(p.x-x,p.y-y);
        if(dist<min){min=dist;selected=p}
      }
      return selected;
    }
    canvas.onpointerleave=hideTip;
    canvas.onpointermove=e=>{
      if(e.pointerType==='touch')return;
      const p=hit(e);
      if(!p){hideTip();return}
      if(hovering===p)return;
      hovering=p;hover.hidden=false;
      hover.replaceChildren(el('b',null,label(p.a)),el('div',null,pair(p.a)),el('div',null,p.a.r.t));
      hover.style.left=Math.max(3,Math.min(canvas.clientWidth-hover.offsetWidth-4,p.x+10))+'px';
      hover.style.top=Math.max(3,p.y<hover.offsetHeight+12?p.y+16:p.y-hover.offsetHeight-10)+'px';
    };
    canvas.onclick=e=>{
      const p=hit(e);if(!p)return;
      const same=positions.filter(v=>v.x===p.x&&v.y===p.y);
      const i=same.findIndex(v=>chosen===v.a);
      choose(same[(i+1)%same.length].a);
    };
    canvas.onkeydown=e=>{
      if(!chosen)return;
      const fn={
        ArrowLeft:()=>step(-1),ArrowUp:()=>step(-1),ArrowRight:()=>step(1),ArrowDown:()=>step(1),
        Home:()=>choose(visible[0]),End:()=>choose(visible.at(-1)),Enter:()=>openPaper(chosen.r),
        ' ':()=>toggle(chosen),Escape:hideTip
      }[e.key];
      if(typeof fn==='function'){e.preventDefault();fn()}
    };
    function toggle(a){
      if(!a)return;
      if(pins.some(b=>b.p===a.p))pins=pins.filter(b=>b.p!==a.p);
      else if(pins.length<6)pins.push(a);
      draw();updateDetail();updateComparison();
    }
    function updateComparison(){
      compare.replaceChildren();compare.hidden=pins.length===0;
      if(compare.hidden)return;
      const bar=el('div','head');
      bar.append(el('h4',null,'工作点对比 · '+pins.length+' / 6'),
        el('span','text','可跨筛选保留。— 表示缺项或已隐藏，方框标出图中已选工况。'),
        button('导出对比 CSV',()=>exportPoints(pins)),
        button('清空对比',()=>{pins=[];draw();updateDetail();updateComparison()}));
      const scroller=el('div','scroller'),table=el('table');
      scroller.tabIndex=0;table.setAttribute('aria-label','工作点逐项对比');
      const tr=table.createTHead().insertRow();tr.append(el('th',null,'论文与工况'));
      for(const a of pins){
        const th=el('th'),paperButton=button(label(a),()=>openPaper(a.r),'paper');
        th.scope='col';paperButton.title=a.r.t;
        th.append(paperButton,el('span','clip',a.r.t));
        if(!visible.some(b=>b.p===a.p))th.append(el('div','id','当前图外'));
        const rem=button('移除',()=>toggle(a));rem.setAttribute('aria-label','移除 '+label(a));th.append(rem);tr.append(th);
      }
      const body=table.createTBody();
      const row=(name,show)=>{
        const tr=body.insertRow(),th=el('th',null,name);th.scope='row';tr.append(th);
        for(const p of pins)tr.append(el('td',null,show(p)));
      };
      row('测试条件',a=>a.p.condition||'—');
      for(const [k,n,u] of cols)row(n+' ('+u+')',a=>metric(a,k,false));
      row('指标来源',a=>[a.p.source,a.p.note].filter(Boolean).join(' · ')||'—');
      scroller.append(table);compare.append(bar,scroller);
    }
    const observer=new ResizeObserver(()=>{
      cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{hideTip();draw()});
    });
    observer.observe(frame);
    return {
      update(points){if(!dead){rows=points;refresh()}},
      compare(r,p){
        if(dead||!r||!p)return false;
        const i=pins.findIndex(a=>a.p===p),full=i<0&&pins.length>=6;
        if(i<0&&!full)pins.push({r,p});
        chosen=visible.find(a=>a.p===p)||chosen;
        draw();updateDetail();updateComparison();
        if(full){
          const notice=el('p','id','已有 6 个工作点，请先移除一项后再加入。');
          notice.setAttribute('role','alert');compare.prepend(notice);
        }else{
          const b=compare.querySelectorAll('.ac-paper')[i<0?pins.length-1:i];
          const s=compare.querySelector('.ac-scroller');
          if(s.scrollWidth>s.clientWidth)s.scrollLeft=b.closest('th').offsetLeft-s.querySelector('th').offsetWidth;
          b.focus({preventScroll:true});
        }
        compare.scrollIntoView({block:'start'});
        return !full;
      },
      destroy(){
        dead=true;observer.disconnect();cancelAnimationFrame(raf);root.remove();
        rows=[];positions=[];visible=[];pins=[];chosen=null;
      }
    };
  }
  window.ADCChart=Object.freeze({create});
})();
