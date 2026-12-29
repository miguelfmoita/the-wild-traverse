"use strict";
(async function expedition(){
  const root = new URL("../",document.currentScript.src);
  const names=["Skye Trail","Knoydart","West Highland Way"];
  const files=["Skye_Trail_2027_Explorer","Knoydart_2027_Explorer","WHW_2027_Explorer"];
  // Read only the embedded JSON from the existing guides. Never execute guide scripts.
  const pages=await Promise.all(files.map(async f=>{
    const r=await fetch(new URL(f+".html",root));
    if(!r.ok) throw Error(f);
    return r.text();
  }));
  function extract(i,key="DATA"){
    const raw=pages[i].split("const "+key+"=")[1];
    return JSON.parse(raw.slice(0,raw.search(/;\s*const /)));
  }
  const extras=[extract(1,"EXTRA"),extract(1,"HORSE")];
  const groups=[extract(0),extract(1),extract(2)];
  pages.length=0;
  const key="wild-traverse-preview-2";
  const config={pick:[0,0,0],extra:[false,false],via:{"0-1":1,"1-2":1,"0-2":1}};
  try{Object.assign(config,JSON.parse(localStorage.getItem(key)))}catch{}
  delete config.start;delete config.out;delete config.back;
  // Older plans could contain only standalone mountains.
  config.pick=groups.map((g,i)=>g[config.pick?.[i]] ? Number(config.pick[i]) : -1);
  if(config.pick.every(i=>i<0)) config.pick.fill(0);
  const add=(parent,tag,text,cls)=>{let item=el(tag,text,cls);parent.append(item);return item};
  const save=()=>{try{localStorage.setItem(key,JSON.stringify(config))}catch{}};
  const cache=new Map();
  function prepare(r){
    if(cache.has(r))return cache.get(r);
    const parts=r.st.map((s,i)=>{
      let k=0;
      const segments=s.segments.map(seg=>{
        let prev;
        return seg.map(([lat,lon,z])=>{
          const p={lat,lon,z};
          if(prev) k+=dist(prev,p);
          prev=p;
          return {...p,k};
        });
      });
      const info=r.info?.[i];
      const raw={label:s.name,segments,k,pts:segments.flat(),complete:segments.every(seg=>seg.every(p=>p.z!=null)),
        description:info?.slice(1,3).filter(Boolean).join("\n\n")||"",wps:[],id:r.file+"#"+i};
      return smoothView(raw,0);
    });
    for(const entry of r.wp){
      const w=Array.isArray(entry)?{lat:entry[0],lon:entry[1],name:entry[2]}:entry;
      const matches=parts.map(p=>nearest(p.segments,w)),min=Math.min(...matches.map(m=>m.off));
      parts.forEach((p,i)=>{
        if(w.ass?.length ? w.ass.some(a=>a[0]===i) : matches[i].off<=Math.max(25,min+1))
          p.wps.push({...w,...matches[i],desc:w.desc||"Sem descrição."});
      });
    }
    cache.set(r,parts);
    return parts;
  }
  function combine(parts,label){
    let k=0;const segments=[],stageIndices=[],wps=[],seen=new Set();
    for(const [i,p] of parts.entries()){
      for(const seg of p.segments){
        stageIndices.push(i);
        segments.push(seg.map(q=>({...q,k:q.k+k})));
      }
      for(const w of p.wps){
        const id=[w.lat,w.lon,w.name].join("|");
        if(!seen.has(id))wps.push({...w,k:w.k+k});
        seen.add(id);
      }
      k+=p.k;
    }
    const description=parts.map(p=>p.label+(p.description?"\n"+p.description:"")).join("\n\n");
    return smoothView({segments,stageIndices,parts,label,description,k,pts:segments.flat(),wps,complete:parts.every(p=>p.complete)},0);
  }
  let blocks=[],stages=[],transfers=[],keepOpen=false;
  function rebuild(){
    blocks=[];stages=[];
    groups.forEach((g,i)=>{
      const r=g[config.pick[i]];
      if(!r)return;
      const parts=[...prepare(r)];
      if(i===1){
        if(config.extra[1])parts.splice(3,0,...prepare(extras[1]));
        if(config.extra[0])parts.unshift(...prepare(extras[0]));
      }
      const start=stages.length;
      const numbered=parts.map((p,j)=>({...p,stageIndex:start+j,label:"E"+(start+j+1)+" · "+p.label.replace(/^(D?\d+|Extra)\s*[—|·-]\s*/,"")}));
      blocks.push({i,start,view:combine(numbered,names[i]),r});
      stages.push(...numbered);
    });
    routes=[combine(stages,"Viagem completa"),...blocks.map(b=>b.view)];
    transfers=blocks.slice(1).map((b,j)=>({key:blocks[j].i+"-"+b.i,label:names[blocks[j].i]+" → "+names[b.i]}));
    $("scope").replaceChildren();
    routes.forEach((r,i)=>add($("scope"),"option",r.label).value=i);
    options(0);
    renderPaths();schedule();save();
  }
  function focusOn(i,j=0){
    $("route").value=i;
    activate(i,j);
    document.querySelector(".scope").scrollIntoView({block:"start"});
  }
  $("scope").onchange=()=>focusOn(+$("scope").value);
  $("all").onclick=()=>focusOn(0);
  const sum=parts=>parts.reduce((s,p)=>s+p.k,0);
  function renderPaths(){
    const box=$("paths");box.replaceChildren();
    add(box,"h2","Percursos · "+fmt(routes[0].k,1)+" km");
    add(box,"p","Cada etapa conta como um dia. Para estudar um troço sem alterar o plano, usa o seletor acima do mapa.");
    groups.forEach((g,i)=>{
      const label=add(box,"label",names[i]);label.htmlFor="path"+i;
      const line=add(box,"div",undefined,"line"),sel=add(line,"select");sel.id=label.htmlFor;
      const chosen=g[config.pick[i]];
      add(sel,"option","Não incluir").value=-1;
      sel.firstChild.disabled=!!chosen&&blocks.length===1;
      g.forEach((r,j)=>{const a=prepare(r);add(sel,"option",r.name+" · "+a.length+" d · "+fmt(sum(a),1)+" km").value=j});
      sel.value=config.pick[i];
      sel.onchange=()=>{config.pick[i]=+sel.value;rebuild()};
      if(!chosen)return;
      const index=blocks.findIndex(b=>b.i===i);
      add(line,"button","Ver").onclick=()=>focusOn(index+1);
      const v=blocks[index].view;
      add(box,"small",v.parts.length+" dias · "+fmt(v.k,1)+" km · D+ "+fmt(v.up,0)+" m · D− "+fmt(v.down,0)+" m");
      if(i===1)extras.forEach((r,j)=>{
        const l=add(box,"label"," "+r.name+" (+1 dia)");
        const input=el("input");input.type="checkbox";input.checked=config.extra[j];l.prepend(input);
        input.onchange=()=>{config.extra[j]=input.checked;rebuild()};
      });
    });

  }
  // UTC days avoid DST and timezone shifts on travelling devices.
  const departure=Date.UTC(2027,4,5),returnFlight=Date.UTC(2027,4,23);
  const dayMs=86400000, slots=(returnFlight-departure)/dayMs-1;
  const dateAt=i=>new Date(departure+i*dayMs);
  const date=i=>dateAt(i).toLocaleDateString("pt-PT",{timeZone:"UTC",weekday:"short",day:"numeric",month:"short"});
  function schedule(){
    const tasks=[];
    blocks.forEach(({i,view},j)=>{
      if(j){
        const t=transfers[j-1];
        const count=Math.max(0,Math.min(slots,Math.trunc(config.via[t.key]??1)));
        for(let n=0;n<count;n++)tasks.push({title:"Transição",detail:t.label});
      }
      for(const part of view.parts)tasks.push({title:names[i],detail:part.label,part});
    });
    const transit=tasks.length-stages.length, balance=slots-tasks.length;
    const free=Math.max(0,balance);
    // Migrate the former single rest block where there is still room.
    if(!Array.isArray(config.restDates)){
      const index=tasks.findIndex(t=>t.part?.id===config.after);
      config.restDates=[];
      if(index>=0)for(let n=0;n<Math.min(config.rest,free);n++)config.restDates.push(index+2+n);
      delete config.after;delete config.rest;
    }
    const rests=new Set(config.restDates.filter(i=>Number.isInteger(i)&&i>=1&&i<=slots).slice(0,free));
    for(let i=slots;rests.size<free;i--)rests.add(i);
    // Keep chosen dates even when temporarily previewing a longer route.
    const dated=[{title:"Voo de ida",detail:"Dia reservado",flight:true}];
    let cursor=0;
    for(let i=1;i<=slots;i++)dated.push(rests.has(i)?{title:"Descanso",rest:true}:tasks[cursor++]);
    dated.push({title:"Voo de regresso",detail:"Dia reservado",flight:true});
    const excess=tasks.slice(cursor);
    const warning=balance===-1?"Falta 1 dia antes do voo de regresso.":"Faltam "+(-balance)+" dias antes do voo de regresso.";
    const summary=stages.length+" a pé · "+transit+" em trânsito · "+free+" de descanso";
    const brief=$("brief");brief.replaceChildren();
    add(brief,"span","5 → 23 de maio de 2027 · 19 dias");
    add(brief,"br");add(brief,"b",summary);
    if(excess.length)add(brief,"div","⚠ "+warning,"flightWarning");
    $("paths").querySelector(".capacity")?.remove();
    const status=add($("paths"),"button",excess.length?"⚠ "+warning+" Ver calendário":"Ver calendário · "+free+" d de descanso","capacity");
    status.classList.toggle("over",!!excess.length);
    status.onclick=()=>{document.querySelector('[data-tab="agenda"]').click();$("agenda").scrollIntoView({block:"start"})};
    const agenda=$("agenda");agenda.replaceChildren();
    add(agenda,"h2","Maio de 2027");
    add(agenda,"p","17 dias entre voos · "+summary);
    if(excess.length){
      const alert=add(agenda,"div",undefined,"over");
      add(alert,"strong",warning);
      add(alert,"p","Sem espaço no calendário");
      for(const t of excess)add(alert,"div",t.title+" · "+t.detail);
    }
    if(transfers.length){
      const panel=add(agenda,"details",undefined,"connections");
      panel.open=!!excess.length||keepOpen;
      add(panel,"summary","Transições · "+transit+(transit===1?" dia":" dias"));
      add(panel,"p","Reserva dias inteiros para mudar de percurso. Escolhe 0 se te deslocares num dia de caminhada.");
      for(const t of transfers){
        const label=add(panel,"label",t.label,"field");
        const select=add(label,"select");
        for(let i=0;i<=slots;i++)add(select,"option",i+(i===1?" dia":" dias")).value=i;
        select.value=Math.min(slots,config.via[t.key]??1);
        select.onchange=()=>{
          config.via[t.key]=Number(select.value);
          keepOpen=true;schedule();save();
        };
      }
      panel.ontoggle=()=>{if(panel.isConnected)keepOpen=panel.open};
    }
    if(free)add(agenda,"p","Nos dias de descanso, escolhe outra data para mover a folga. As etapas mantêm a ordem.");
    const week=add(agenda,"div",undefined,"week");
    dated.forEach(({title,detail,part,flight,rest},i)=>{
      const d=add(week,part?"button":"div",undefined,part?"day":"day extra");
      if(!i)d.style.setProperty("--first-day",(dateAt(0).getUTCDay()+6)%7+1);
      add(d,"time",date(i)).dateTime=dateAt(i).toISOString().slice(0,10);
      const body=add(d,"span",title);
      if(detail)add(body,"small",detail);
      if(flight)d.classList.add("flight");
      if(rest){
        d.classList.add("rest");
        const move=add(body,"select");
        move.setAttribute("aria-label","Mover descanso de "+date(i));
        add(move,"option","Mover para…").value=i;
        for(let j=1;j<=slots;j++)if(!rests.has(j))add(move,"option",date(j)).value=j;
        move.onchange=()=>{
          const target=Number(move.value);
          rests.delete(i);rests.add(target);
          config.restDates=[...rests].reverse();
          schedule();save();
          const control=$("agenda").querySelectorAll(".day")[target].querySelector("select");
          control.focus({preventScroll:true});control.scrollIntoView({block:"nearest"});
        };
      }
      if(part){
        add(body,"small",fmt(part.k,1)+" km · +"+fmt(part.up,0)+" / −"+fmt(part.down,0)+" m");
        d.onclick=()=>focusOn(0,part.stageIndex+1);
      }
    });
  }
  document.querySelectorAll("[data-tab]").forEach(b=>{
    b.setAttribute("aria-expanded","false");
    b.setAttribute("aria-controls",b.dataset.tab);
    b.onclick=()=>{const show=$(b.dataset.tab).hidden;
      document.querySelectorAll("[data-tab]").forEach(t=>{
        const open=show&&b===t;
        $(t.dataset.tab).hidden=!open;t.setAttribute("aria-expanded",String(open));
      });
    };
  });
  rebuild();
})().catch(err=>{$("brief").textContent="Não foi possível carregar os percursos. Volta a abrir com ligação à Internet.";console.error(err)});
