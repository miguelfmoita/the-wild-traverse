"use strict";
(async function expedition(){
  const root = new URL("../",document.currentScript.src);
  const names=["Skye Trail","Knoydart","West Highland Way","Ring of Steall","Ben Nevis","Bidean nam Bian"];
  const files=["Skye_Trail_2027_Explorer","Knoydart_2027_Explorer","WHW_2027_Explorer","Scotland_2027_Master_Planner"];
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
  const master=extract(3), extras=[extract(1,"EXTRA"),extract(1,"HORSE")];
  const groups=[extract(0),extract(1),extract(2),master[3],[...master[4],...master[5]],master[6]];
  pages.length=0;
  const key="wild-traverse-preview-2";
  const config={pick:[0,0,0,-1,-1,-1],extra:[false,false],start:"2027-05-05",out:1,back:1,rest:0,after:"",via:{"0-1":1,"1-2":1,"0-2":1}};
  try{Object.assign(config,JSON.parse(localStorage.getItem(key)))}catch{}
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
  let blocks=[],stages=[],transfers=[],calendar=[];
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
    add(box,"a","Consultar Mountain Catalogue ↗").href=new URL("Mountain_Catalogue.html",root);
  }
  const dateAt=i=>new Date(Date.parse(config.start+"T00:00:00Z")+86400000*i);
  const date=(i,long=false)=>dateAt(i).toLocaleDateString("pt-PT",{timeZone:"UTC",day:"numeric",month:long?"long":"short",year:long?"numeric":undefined});
  function schedule(){
    calendar=[];
    function append(n,title,detail=""){for(let j=0;j<n;j++)calendar.push({title,detail})}
    append(config.out,"Viagem de ida");
    const stop=stages.find(p=>p.id===config.after)||stages.at(-1);
    blocks.forEach(({i,view},j)=>{
      if(j){const t=transfers[j-1];append(config.via[t.key]||0,"Transição",t.label)}
      for(const p of view.parts){
        calendar.push({title:names[i],detail:p.label,part:p});
        if(p===stop)append(config.rest,"Paragem",names[i]);
      }
    });
    append(config.back,"Viagem de regresso");
    const n=calendar.length;
    $("brief").replaceChildren();
    add($("brief"),"span",date(0,true)+" → "+date(n-1,true));
    add($("brief"),"br");
    add($("brief"),"b",stages.length+" dias a pé · "+n+" dias no total");
    const box=$("days");box.replaceChildren();
    add(box,"h2","Fim da viagem · "+date(n-1,true));
    add(box,"p",stages.length+" dias a pé · "+(n-stages.length-config.rest)+" de viagem e transições · "+config.rest+" de paragem");
    function field(name,obj,k,type="number"){
      const l=add(box,"label",name,"field"),input=add(l,"input");
      input.type=type;input.value=obj[k]??0;
      if(type==="number"){input.min=0;input.max=365}
      input.onchange=()=>{
        if(!input.value||!input.checkValidity()){input.value=obj[k]??0;return}
        obj[k]=type==="number"?+input.value:input.value;
        schedule();save();
      };
    }
    field("Data de início",config,"start","date");
    field("Viagem de ida",config,"out");
    transfers.forEach(t=>field(t.label,config.via,t.key));
    field("Dias de paragem",config,"rest");
    if(config.rest){
      const l=add(box,"label","Paragem depois de"),sel=add(l,"select");
      stages.forEach(p=>add(sel,"option",p.label).value=p.id);sel.value=stop.id;
      sel.onchange=()=>{config.after=sel.value;schedule();save()};
    }
    field("Viagem de regresso",config,"back");
    add(box,"p","Última caminhada · "+date(calendar.findLastIndex(d=>d.part),true)+" · Média de "+fmt(routes[0].k/stages.length,1)+" km por dia a pé.");
    const agenda=$("agenda");agenda.replaceChildren();
    add(agenda,"h2","Calendário · "+n+" dias");
    const week=add(agenda,"div",undefined,"week");
    calendar.forEach(({title,detail,part},i)=>{
      const d=add(week,part?"button":"div",undefined,part?"day":"day extra");
      if(!i)d.style.setProperty("--first-day", (dateAt(0).getUTCDay()+6)%7+1);
      add(d,"time",dateAt(i).toLocaleDateString("pt-PT",{weekday:"short",timeZone:"UTC"})+" "+date(i));
      const body=add(d,"span",title);
      if(detail)add(body,"small",detail);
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
