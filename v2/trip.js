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
  // Bind joins to the actual neighbouring tracks, not to their position in the trip.
  const joins=new Set(Array.isArray(config.joins)?config.joins:[]);
  const edge=(a,b)=>JSON.stringify([a.id,b.id]);
  const code=p=>"E"+(p.stageIndex+1);
  function planDays(view){
    const groups=[];
    for(const p of view.parts){
      const last=groups.at(-1);
      if(last && joins.has(edge(last.at(-1),p)))last.push(p);
      else groups.push([p]);
    }
    view.walkDays=groups.length;
    return groups.map(parts=>{
      if(parts.length===1)return parts[0];
      const day=combine(parts,parts.map(code).join(" + ")+" · "+view.label);
      day.walkDays=1;
      routes.push(day);
      return day;
    });
  }
  let editOpen=false,highlight=null;
  function showDay(p){
    if(p.parts)focusOn(routes.indexOf(p));
    else focusOn(0,p.stageIndex+1);
  }
  const metrics=p=>fmt(p.k,1)+" km · +"+fmt(p.up,0)+" / −"+fmt(p.down,0)+" m";
  const displayed=p=>Number($("smooth").value)?smoothView(p,Number($("smooth").value)):p;
  function editor(box){
    const panel=add(box,"details",undefined,"connections joiner");
    panel.open=editOpen;
    panel.ontoggle=()=>{if(panel.isConnected)editOpen=panel.open};
    add(panel,"summary","Juntar ou separar etapas");
    add(panel,"p","Junta etapas seguidas do mesmo percurso. Cada junção liberta um dia. As distâncias incluem apenas o traçado do GPX.");
    for(const {view,days} of blocks){
      add(panel,"h3",view.label+" · "+days.length+" d");
      const data=view.parts.map(displayed);
      view.parts.forEach((p,i)=>{
        const row=add(panel,"div",undefined,"joinRow");
        const info=add(row,"div",p.label);
        add(info,"small",metrics(data[i]));
        if(!i)return;
        const id=edge(view.parts[i-1],p),joined=joins.has(id);
        const b=add(row,"button",joined?"Separar":"Juntar ↑");
        const prev=code(view.parts[i-1]);
        b.setAttribute("aria-label",joined?"Separar "+prev+" e "+code(p):"Juntar "+code(p)+" a "+prev);
        b.dataset.boundary=p.stageIndex;
        if(joined)row.classList.add("joined");
        b.onclick=()=>{
          const top=b.getBoundingClientRect().top;
          if(joined)joins.delete(id);else joins.add(id);
          config.joins=[...joins];editOpen=true;highlight=null;
          rebuild();
          const replacement=document.querySelector('[data-boundary="'+p.stageIndex+'"]');
          replacement.focus({preventScroll:true});
          window.scrollBy(0,replacement.getBoundingClientRect().top-top);
        };
        const day=days.find(d=>d.parts?.at(-1)===p);
        if(day){
          const combined=add(panel,"button",day.parts.map(code).join(" + ")+" · "+metrics(displayed(day))+" ↗","combined");
          combined.onclick=()=>showDay(day);
        }
      });
    }
  }
  const metricsList=[
    ["Distância",p=>p.k,n=>fmt(n,1)+" km"],
    ["Subida · D+",p=>p.up,n=>fmt(n,0)+" m"],
    ["Descida · D−",p=>p.down,n=>fmt(n,0)+" m"],
    ["Km-esforço",p=>p.k+p.up/100,n=>fmt(n,1)+" km-e"],
    ["Tempo estimado",p=>p.k/4+p.up/600,n=>{const m=Math.round(n*60);return Math.floor(m/60)+" h "+String(m%60).padStart(2,"0")+" min"}]
  ];
  function chart(box,dated){
    const card=add(box,"div",undefined,"effort");
    const header=add(card,"div",undefined,"chartHeader");
    add(header,"strong","Esforço diário");
    const metric=add(header,"select");metric.setAttribute("aria-label","Medida de esforço diário");
    metricsList.forEach(([label],i)=>add(metric,"option",label).value=i);
    metric.value=metricsList[config.metric]?config.metric:0;
    const plot=add(card,"div",undefined,"bars");
    const readout=add(card,"div",undefined,"dayReadout");
    readout.setAttribute("aria-live","polite");
    const note=add(card,"small");
    const data=dated.map(d=>d.part?displayed(d.part):null);
    function paint(){
      plot.replaceChildren();
      const [label,get,format]=metricsList[+metric.value];
      const values=data.map(p=>p&&p.complete!==false?get(p):p&&metric.value==="0"?p.k:null);
      const maximum=Math.max(0,...values.filter(Number.isFinite));
      const peak=values.indexOf(maximum);
      const buttons=[];
      function select(i){
        highlight=i;
        buttons.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
        const d=dated[i];
        readout.replaceChildren();
        const text=add(readout,"div");
        add(text,"strong",date(i)+" · "+(data[i]?data[i].parts?.map(code).join(" + ")||code(data[i]):d.title));
        add(text,"small",data[i]?label+" · "+(values[i]===null?"Sem dados":format(values[i])):(d.detail||"Dia livre"));
        if(data[i])add(readout,"button","Ver dia").onclick=()=>showDay(d.part);
      }
      dated.forEach((d,i)=>{
        const b=add(plot,"button",undefined,"bar");buttons.push(b);
        const value=values[i];
        const description=date(i)+" · "+(d.detail||d.title)+(value===null?"":" · "+format(value));
        b.title=description;b.setAttribute("aria-label",description);
        const col=add(b,"span");
        const ink=add(col,"i");
        if(value!==null)ink.style.height=Math.max(2,100*value/(maximum||1))+"%";
        else ink.className="idle";
        add(b,"small",String(i+5));
        b.onclick=()=>select(i);
      });
      select(highlight??(peak<0?0:peak));
      note.textContent=(peak>=0?"Máximo a "+(peak+5)+" de maio · "+format(maximum)+". ":"")+
        (metric.value==="3"?"Distância + 1 km por 100 m de subida.":metric.value==="4"?"Estimativa a 4 km/h + 1 h por 600 m de subida. Exclui pausas, terreno e meteorologia.":"Toca numa barra para consultar o dia.");
    }
    metric.onchange=()=>{config.metric=+metric.value;highlight=null;paint();save()};
    paint();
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
    for(const block of blocks)block.days=planDays(block.view);
    routes[0].walkDays=blocks.reduce((n,b)=>n+b.days.length,0);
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
    add(box,"p","Podes juntar etapas no calendário. Para estudar um troço sem alterar o plano, usa o seletor acima do mapa.");
    groups.forEach((g,i)=>{
      const label=add(box,"label",names[i]);label.htmlFor="path"+i;
      const line=add(box,"div",undefined,"line"),sel=add(line,"select");sel.id=label.htmlFor;
      const chosen=g[config.pick[i]];
      add(sel,"option","Não incluir").value=-1;
      sel.firstChild.disabled=!!chosen&&blocks.length===1;
      g.forEach((r,j)=>{const a=prepare(r);add(sel,"option",r.name+" · "+a.length+" etapas · "+fmt(sum(a),1)+" km").value=j});
      sel.value=config.pick[i];
      sel.onchange=()=>{config.pick[i]=+sel.value;rebuild()};
      if(!chosen)return;
      const index=blocks.findIndex(b=>b.i===i);
      add(line,"button","Ver").onclick=()=>focusOn(index+1);
      const v=blocks[index].view;
      add(box,"small",v.walkDays+" d · "+fmt(v.k,1)+" km · D+ "+fmt(v.up,0)+" m · D− "+fmt(v.down,0)+" m");
      if(i===1)extras.forEach((r,j)=>{
        const l=add(box,"label"," "+r.name+" (+1 etapa)");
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
      for(const part of blocks[j].days)tasks.push({title:names[i],detail:part.parts?.map(p=>p.label).join(" + ")||part.label,part});
    });
    const transit=tasks.length-routes[0].walkDays, balance=slots-tasks.length;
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
    const summary=routes[0].walkDays+" a pé · "+transit+" em trânsito · "+free+" de descanso";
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
    editor(agenda);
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
    chart(agenda,dated);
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
        add(body,"small",metrics(displayed(part)));
        d.onclick=()=>showDay(part);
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
  $("smooth").addEventListener("change",schedule);
  rebuild();
})().catch(err=>{$("brief").textContent="Não foi possível carregar os percursos. Volta a abrir com ligação à Internet.";console.error(err)});
