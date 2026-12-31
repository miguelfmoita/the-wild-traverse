"use strict";
(async function expedition(){
  const root = new URL("../",document.currentScript.src);
  const names=["Skye Trail","Knoydart","West Highland Way"];
  const {groups:sets,extras:walks,day6}=window.WTRoutes;
  async function loadRoute({file,name,notes=[]}){
    let xml=window.WTBundle?.[file];
    if(!xml){
      const res=await fetch(new URL("data/tracks/"+file,root),{cache:"no-cache"});
      if(!res.ok)throw Error(file);
      xml=await res.text();
    }
    const route=parseTrail(xml,file);
    let hash=2166136261;
    for(let i=0;i<xml.length;i++)hash=Math.imul(hash^xml.charCodeAt(i),16777619);
    route.revision=(hash>>>0).toString(16);
    route.personal=false;
    route.name=name;
    route.st.forEach(({name,segments},i)=>{
      if(!segments.some(s=>s.some(p=>p[0]!==s[0][0]||p[1]!==s[0][1])))throw Error(file);
      if(!route.info[i][1]&&notes[i]?.[0]===name)route.info[i]=notes[i];
    });
    return route;
  }
  const [groups,extras,alt]=await Promise.all([
    Promise.all(sets.map(group=>Promise.all(group.map(loadRoute)))),
    Promise.all(walks.map(loadRoute)),
    loadRoute({file:day6,name:"Loch na Creitheach"}).catch(()=>null)
  ]);
  const main=groups[0][0];
  const ends=s=>[s.segments[0][0],s.segments.at(-1).at(-1)];
  let valley=null;
  if(alt?.st.length===1 && main.st[5] && ends(alt.st[0]).every(([lat,lon],i)=>{
    const [a,b]=ends(main.st[5])[i];
    return dist({lat,lon},{lat:a,lon:b})<0.05;
  })){
    valley={...main,name:main.name+" · D6 pelo vale",file:day6,revision:main.revision+"/"+alt.revision,st:main.st.slice(),info:main.info.slice()};
    valley.st[5]=alt.st[0];
    valley.info[5]=alt.info[0];
  }
  // One local variant per crossing. Keep built-in choices and numbering stable.
  const personalSlot=groups.map(g=>g.length);
  const localOnly=new Set();
  const cache=new Map();
  // IndexedDB structured clones keep a saved GPX independent of later imports.
  // The working copy uses its own slot; opening a scenario never replaces a personal GPX.
  const snapshotSlot=personalSlot.map(n=>n+1);
  const planBox=$("scenarios");
  let planDB,plans=[],planMetrics,selectedPlan="",busy=false;
  const uid=()=>crypto.randomUUID?.()||Date.now()+"-"+Math.random();
  function transaction(mode,work){
    return new Promise((resolve,reject)=>{
      const tx=planDB.transaction(["meta","data"],mode);
      tx.oncomplete=()=>resolve(result?.result);
      tx.onabort=()=>reject(tx.error);
      let result;
      try{result=work(tx.objectStore("meta"),tx.objectStore("data"))}
      catch(e){tx.abort();reject(e)}
    });
  }
  function installGPX(trails){
    groups.forEach((g,i)=>{
      const slot=snapshotSlot[i];
      cache.delete(g[slot]);delete g[slot];
      if(trails[i])g[slot]={...trails[i],name:"Cenário · "+trails[i].file};
    });
  }
  async function initPlans(){
    try{
      planDB=await new Promise((resolve,reject)=>{
        const req=indexedDB.open("wild-traverse-scenarios",1);
        req.onupgradeneeded=()=>{
          req.result.createObjectStore("meta",{keyPath:"id"});
          req.result.createObjectStore("data");
        };
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
      });
      plans=await transaction("readonly",m=>m.getAll());
      const working=await transaction("readonly",(m,d)=>d.get("working"));
      if(working)installGPX(working);
    }catch{planDB=null}
  }
  const copyConfig=()=>JSON.parse(JSON.stringify({
    pick:config.pick,extra:config.extra,via:config.via,restDates:config.restDates,
    metric:config.metric??0,smooth:$("smooth").value
  }));
  function fingerprint(){
    const c=copyConfig();
    delete c.metric;
    c.pick=c.pick.map((j,i)=>{
      const r=groups[i][j];
      return r ? [r.file,r.revision??"original"] : j;
    });
    return JSON.stringify(c);
  }
  const activePlan=()=>plans.find(p=>p.id===config.planId);
  function setActive(p){
    config.planId=p?.id||"";
    config.planState=p?fingerprint():"";
    save();
  }
  function capture(){
    const settings=copyConfig();
    const trails=groups.map((g,i)=>{
      const r=g[settings.pick[i]];
      if(!r?.personal)return null;
      settings.pick[i]=snapshotSlot[i];
      return r;
    });
    return {settings,trails};
  }
  function summaryData(){
    const full=routes[0];
    return {routeVersions:blocks.filter(b=>!b.r.personal).map(b=>[b.r.file,b.r.revision]),km:full.k,up:full.up,down:full.down,walk:stages.length,...planMetrics,
      sections:blocks.map(({i,r,view})=>names[i]+" · "+(r.personal?r.file:r.name)+" · "+view.parts.length+" d"),
      hikes:blocks.some(b=>b.i===1&&!b.r.personal)?extras.filter((_,j)=>config.extra[j]).map(r=>r.name):[]};
  }
  const dayCount=n=>n+(n===1?" dia":" dias");
  function changedRoutes(p){
    return !p.routeVersions || p.routeVersions.some(([f,v])=>!groups.some(g=>g.some(r=>r.file===f&&r.revision===v)));
  }
  function describePlan(box,p){
    if(changedRoutes(p))add(box,"small","Resumo anterior. Abre o cenário para recalcular e usa Atualizar para guardar os novos totais.");
    add(box,"small",p.sections.join("\n"),"planRoutes");
    if(p.hikes.length)add(box,"small",p.hikes.join(" · "));
    const rest=p.dates.length?"Descanso a "+p.dates.map(n=>n+5).join(", ")+" de maio":"Sem dias de descanso";
    add(box,"small",dayCount(p.transit)+" em trânsito · "+rest);
    if(p.balance<0)add(box,"strong","⚠ Excede o calendário em "+dayCount(-p.balance),"planOverflow");
  }
  function nameDialog(action,p){
    const modal=add(document.body,"dialog",undefined,"previewGPX planDialog");
    const form=add(modal,"form");
    const label=add(form,"label",action==="rename"?"Renomear cenário":action==="duplicate"?"Duplicar cenário":"Guardar plano atual");
    const input=add(label,"input");
    input.required=true;input.maxLength=60;input.placeholder="Ex. Plano A";
    input.value=action==="rename"?p.name:action==="duplicate"?p.name.slice(0,51)+" · cópia":"";
    const note=add(form,"p");
    const actions=add(form,"div",undefined,"gpxTools");
    const cancel=add(actions,"button","Cancelar");cancel.type="button";cancel.onclick=()=>modal.close();
    add(actions,"button","Guardar").type="submit";
    form.onsubmit=e=>{
      e.preventDefault();
      const name=input.value.trim();
      if(!name||plans.some(x=>(action!=="rename"||x.id!==p.id)&&x.name.toLowerCase()===name.toLowerCase())){
        note.textContent="Escolhe um nome diferente.";return;
      }
      modal.close();perform(action,p,name);
    };
    modal.onclose=()=>modal.remove();
    modal.showModal();input.select();
  }
  async function perform(action,p,name){
    if(busy)return;
    const dirty=!activePlan()||config.planState!==fingerprint();
    if(action==="open"&&dirty&&!confirm("Abrir «"+p.name+"»? As alterações não guardadas do plano atual serão substituídas."))return;
    if(action==="update"&&!confirm("Substituir «"+p.name+"» pelo plano atual, incluindo os GPX selecionados?"))return;
    if(action==="remove"&&!confirm("Eliminar o cenário «"+p.name+"»? O plano em edição mantém-se."))return;
    busy=true;
    const lock=add(document.body,"dialog","A preparar o cenário…","previewGPX");
    lock.oncancel=e=>e.preventDefault();lock.showModal();
    let msg="";
    try{
      if(action==="open"){
        const data=await transaction("readonly",(m,d)=>d.get(p.id));
        if(!data)throw Error();
        await transaction("readwrite",(m,d)=>d.put(data.trails,"working"));
        installGPX(data.trails);
        const {smooth,...settings}=data.settings;
        Object.assign(config,settings,{smooth});$("smooth").value=smooth;
        highlight=null;keepOpen=false;setActive(p);rebuild();
        msg="Cenário aberto · "+p.name;
      }else if(action==="remove"){
        await transaction("readwrite",(m,d)=>{m.delete(p.id);d.delete(p.id)});
        plans=plans.filter(x=>x.id!==p.id);
        if(config.planId===p.id)setActive(null);
        selectedPlan="";msg="Cenário eliminado.";
      }else{
        const id=["rename","update"].includes(action)?p.id:uid();
        const fromCurrent=action==="new"||action==="update";
        const item={...(fromCurrent?summaryData():p),id,name:name||p.name,modified:Date.now()};
        const data=fromCurrent?capture():action==="duplicate"?await transaction("readonly",(m,d)=>d.get(p.id)):null;
        if(action==="duplicate"&&!data)throw Error();
        await transaction("readwrite",(m,d)=>{
          if(action==="new"||action==="duplicate")m.add(item);else m.put(item);
          if(data)d.put(data,id);
        });
        plans=[item,...plans.filter(x=>x.id!==id)];
        if(fromCurrent)setActive(item);
        selectedPlan=id;msg="Guardado · "+item.name;
      }
    }catch{msg="Não foi possível concluir a operação. Verifica o armazenamento local."}
    finally{lock.close();lock.remove();busy=false;renderPlans(msg)}
  }
  function renderPlans(message=""){
    if(!planBox||!planMetrics)return;
    const active=activePlan();
    const changed=active&&config.planState!==fingerprint();
    $("planTag")?.remove();
    if(active)add($("brief"),"div",active.name+(changed?" · alterações por guardar":""),"planTag").id="planTag";
    planBox.replaceChildren();
    add(planBox,"h2","Cenários");
    if(!planDB){add(planBox,"p","O armazenamento local está indisponível. Abre a app numa janela normal do Safari.");return}
    const currentInfo=add(planBox,"div",undefined,"planCurrent");
    add(currentInfo,"strong",active?active.name+(changed?" · alterado":""):"Plano atual");
    const live=summaryData();
    add(currentInfo,"small",fmt(live.km,1)+" km · "+live.walk+" d a pé · "+live.transit+" d em trânsito · "+Math.max(0,live.balance)+" d de descanso");
    if(live.balance<0)add(currentInfo,"small","⚠ Excede o calendário em "+dayCount(-live.balance));
    const actions=add(currentInfo,"div",undefined,"planActions");
    add(actions,"button","Guardar como…").onclick=()=>nameDialog("new");
    if(active)add(actions,"button","Atualizar").onclick=()=>perform("update",active);
    const status=add(planBox,"p",message);status.setAttribute("role","status");
    if(plans.length){
      add(planBox,"h3","Comparar cenários");
      const table=add(planBox,"table",undefined,"planTable");
      const header=add(add(table,"thead"),"tr");
      for(const field of ["Cenário","km","D+ / D−","A pé","Folgas"])add(header,"th",field);
      const tbody=add(table,"tbody");
      const chosen=plans.find(x=>x.id===selectedPlan)||active||plans[0];
      const details=add(planBox,"div",undefined,"planDetails");
      function choose(item){
        selectedPlan=item.id;
        tbody.querySelectorAll("button").forEach((b,j)=>b.setAttribute("aria-pressed",String(plans[j].id===item.id)));
        details.replaceChildren();
        add(details,"strong",item.name);
        describePlan(details,item);
        const buttons=add(details,"div",undefined,"planActions");
        for(const [a,label] of [["open","Abrir"],["duplicate","Duplicar"],["rename","Renomear"],["remove","Eliminar"]]){
          const b=add(buttons,"button",label);b.dataset.action=a;
          b.onclick=()=>["duplicate","rename"].includes(a)?nameDialog(a,item):perform(a,item);
        }
      }
      for(const item of plans){
        const row=add(tbody,"tr");
        const b=add(add(row,"td"),"button",item.name+(changedRoutes(item)?" · rever":""));
        row.onclick=()=>choose(item);
        add(row,"td",fmt(item.km,1));
        const elev=add(row,"td");
        add(elev,"div",item.up==null?"—":"+"+fmt(item.up,0));
        add(elev,"div",item.down==null?"—":"−"+fmt(item.down,0));
        add(row,"td",item.walk);
        add(row,"td",item.balance<0?"⚠ "+item.balance:item.balance);
      }
      choose(chosen);
      add(planBox,"small","Toca num cenário para ver os detalhes. Desníveis em metros, sem suavização. Valores negativos indicam dias em falta.");
    }
    add(planBox,"p","Os cenários e os GPX pessoais incluídos ficam guardados só neste navegador ou app. Limpar os dados do site apaga as cópias locais.");
  }

  function storeGPX(mode,fn){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open("wild-traverse-personal-gpx",1);
      req.onupgradeneeded=()=>req.result.createObjectStore("trails");
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result;
        db.onversionchange=()=>db.close();
        const tx=db.transaction("trails",mode);
        const result=fn(tx.objectStore("trails"));
        tx.oncomplete=()=>{db.close();resolve(result.result)};
        tx.onabort=()=>{db.close();reject(tx.error)};
      };
    });
  }
  function parseTrail(xml,file){
    const doc=new DOMParser().parseFromString(xml,"application/xml"),root=doc.documentElement;
    if(root.localName!=="gpx"||doc.getElementsByTagNameNS("*","parsererror").length)
      throw Error("Ficheiro GPX inválido.");
    const children=(n,tag)=>Array.from(n.children).filter(x=>x.localName===tag);
    const description=n=>val(n,"desc")||val(n,"cmt");
    const coords=(n,tag)=>children(n,tag).map(x=>{
      const p=point(x);return [p.lat,p.lon,p.z];
    });
    let rows=children(root,"trk").map(n=>({n,segs:children(n,"trkseg").map(x=>({node:x,points:coords(x,"trkpt")})).filter(s=>s.points.length>1)})).filter(r=>r.segs.length);
    if(!rows.length)rows=children(root,"rte").map(n=>({n,segs:[{node:n,points:coords(n,"rtept")}]})).filter(r=>r.segs[0].points.length>1);
    if(!rows.length)throw Error("O GPX não contém um percurso válido com pelo menos dois pontos.");
    if(rows.length===1&&rows[0].segs.length>1)rows=rows[0].segs.map(s=>({n:s.node,segs:[s]}));
    const r={name:"GPX pessoal · "+file.replace(/\.gpx$/i,""),file,personal:true,st:[],info:[],wp:[]};
    for(const {n,segs} of rows){
      const name=val(n,"name")||"Etapa "+(r.st.length+1);
      r.st.push({name,segments:segs.map(s=>s.points)});
      r.info.push([name,description(n)]);
    }
    return r;
  }
  function importControls(box,i,chosen){
    const controls=add(box,"div",undefined,"gpxTools");
    const input=add(controls,"input");input.type="file";input.accept=".gpx,application/gpx+xml,application/xml,text/xml";input.hidden=true;
    const update=add(controls,"button","Atualizar GPX");
    update.setAttribute("aria-label","Atualizar GPX · "+names[i]);
    update.onclick=()=>{input.value="";input.click()};
    const slot=personalSlot[i],g=groups[i],previous=g[slot];
    const message=add(box,"small");message.setAttribute("role","status");
    if(previous){
      message.textContent=(localOnly.has(i)?"Só nesta sessão · ":"Neste dispositivo · ")+previous.file;
      const remove=add(controls,"button","Remover GPX");
      remove.onclick=async()=>{
        if(!confirm("Remover a cópia local de "+previous.file+"? O ficheiro original fica intacto."))return;
        try{await storeGPX("readwrite",s=>s.delete(i))}
        catch{if(!localOnly.has(i)){message.textContent="Não foi possível remover a cópia local.";return}}
        delete g[slot];cache.delete(previous);localOnly.delete(i);
        if(config.pick[i]===slot)config.pick[i]=0;
        rebuild();
      };
    }
    input.onchange=async()=>{
      const file=input.files[0];if(!file)return;
      update.disabled=true;message.textContent="A ler o GPX…";
      let trail;
      try{
        trail=parseTrail(await file.text(),file.name);trail.revision=uid();
        const parts=prepare(trail);
        if(parts.some(p=>!(p.k>0)))throw Error("Há uma etapa sem distância. Verifica o ficheiro.");
        if(!controls.isConnected){cache.delete(trail);return}
        const dialog=add(document.body,"dialog",undefined,"previewGPX");
        dialog.setAttribute("aria-label","Atualizar GPX · "+names[i]);
        add(dialog,"h2",names[i]);
        add(dialog,"p",file.name);
        const old=blocks.find(b=>b.i===i)?.view.parts.length||0;
        add(dialog,"strong",old+" → "+parts.length+" dias a pé · "+fmt(sum(parts),1)+" km");
        const selected=groups.map((_,j)=>j).filter(j=>i===j||config.pick[j]>=0);
        const travel=selected.slice(1).reduce((n,j,k)=>n+Math.min(slots,config.via[selected[k]+"-"+j]??1),0);
        const free=slots-travel-stages.length+old-parts.length;
        add(dialog,"p",free<0?"⚠ Excede os dias disponíveis em "+(-free)+" d.":"Descanso disponível · "+free+" d");
        if(parts.length===1)add(dialog,"p","O traçado é contínuo e conta como um único dia.");
        if(parts.some(p=>!p.complete))add(dialog,"p","Altimetria incompleta. Alguns desníveis ficarão indisponíveis.");
        const list=add(dialog,"ol");
        parts.forEach(p=>add(list,"li",p.label+" · "+fmt(p.k,1)+" km"));
        add(dialog,"p",previous?"Substitui o GPX pessoal deste trilho. As variantes originais ficam disponíveis.":"Fica como variante local. As variantes originais continuam disponíveis.");
        const actions=add(dialog,"div",undefined,"gpxTools");
        const cancel=add(actions,"button","Cancelar"),apply=add(actions,"button","Usar GPX");
        cancel.onclick=()=>dialog.close();
        dialog.onclose=()=>{dialog.remove();if(g[slot]!==trail){cache.delete(trail);update.disabled=false;message.textContent=previous?.file||""}};
        apply.onclick=async()=>{
          apply.disabled=cancel.disabled=true;dialog.oncancel=e=>e.preventDefault();
          try{await storeGPX("readwrite",s=>s.put({...trail,slot:i},i));localOnly.delete(i)}
          catch{localOnly.add(i)}
          g[slot]=trail;config.pick[i]=slot;cache.delete(previous);highlight=null;
          dialog.close();rebuild();focusOn(blocks.findIndex(b=>b.i===i)+1);
          if(localOnly.has(i))alert("Não foi possível guardar neste dispositivo. O novo GPX está disponível apenas nesta sessão.");
        };
        dialog.showModal();
      }catch(err){
        cache.delete(trail);update.disabled=false;
        message.textContent=err.message+" O plano anterior foi mantido.";
      }
    };
  }

  try{
    const saved=await storeGPX("readonly",s=>s.getAll());
    for(const trail of saved)if(groups[trail.slot])groups[trail.slot].push(trail);
  }catch{}
  if(valley)groups[0][4]=valley;
  await initPlans();
  const key="wild-traverse-preview-2";
  const config={pick:[0,0,0],extra:[false,false],via:{"0-1":1,"1-2":1,"0-2":1}};
  try{Object.assign(config,JSON.parse(localStorage.getItem(key)))}catch{}
  delete config.joins;delete config.start;delete config.out;delete config.back;
  // Older plans could contain only standalone mountains.
  config.pick=groups.map((g,i)=>g[config.pick?.[i]] ? Number(config.pick[i]) : -1);
  if(config.pick.every(i=>i<0)) config.pick.fill(0);
  const add=(parent,tag,text,cls)=>{let item=el(tag,text,cls);parent.append(item);return item};
  const save=()=>{try{localStorage.setItem(key,JSON.stringify(config))}catch{}};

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
  let highlight=null;
  const code=p=>"E"+(p.stageIndex+1);
  function showDay(p){focusOn(0,p.stageIndex+1)}
  const metrics=p=>fmt(p.k,1)+" km"+(p.complete?" · +"+fmt(p.up,0)+" / −"+fmt(p.down,0)+" m":" · Sem desnível completo");
  const displayed=p=>Number($("smooth").value)?smoothView(p,Number($("smooth").value)):p;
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
        add(text,"strong",date(i)+" · "+(data[i]?code(data[i]):d.title));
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
      if(i===1&&!r.personal){
        if(config.extra[1])parts.splice(3,0,...prepare(extras[1]));
        if(config.extra[0])parts.unshift(...prepare(extras[0]));
      }
      const start=stages.length;
      const numbered=parts.map((p,j)=>({...p,trailId:i,stageIndex:start+j,label:"E"+(start+j+1)+" · "+p.label.replace(/^(D?\d+|Extra)\s*[—|·-]\s*/,"")}));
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
    add(box,"p","Cada etapa conta como um dia. Usa um track por etapa ou um único track com vários segmentos. Atualizar GPX cria uma opção só neste dispositivo. Os pontos de interesse são associados ao traçado automaticamente.");
    if(!valley)add(box,"small","Variante pelo vale indisponível. Confere a ligação da etapa 6.");
    groups.forEach((g,i)=>{
      const label=add(box,"label",names[i]);label.htmlFor="path"+i;
      const line=add(box,"div",undefined,"line"),sel=add(line,"select");sel.id=label.htmlFor;
      const chosen=g[config.pick[i]];
      add(sel,"option","Não incluir").value=-1;
      sel.firstChild.disabled=!!chosen&&blocks.length===1;
      g.forEach((r,j)=>{const a=prepare(r);add(sel,"option",r.name+" · "+a.length+(a.length===1?" etapa · ":" etapas · ")+fmt(sum(a),1)+" km").value=j});
      sel.value=config.pick[i];
      sel.onchange=()=>{config.pick[i]=+sel.value;rebuild()};
      if(!chosen){importControls(box,i,chosen);return}
      const index=blocks.findIndex(b=>b.i===i);
      add(line,"button","Ver").onclick=()=>focusOn(index+1);
      const v=blocks[index].view;
      add(box,"small",v.parts.length+" d · "+fmt(v.k,1)+" km · D+ "+fmt(v.up,0)+" m · D− "+fmt(v.down,0)+" m");
      importControls(box,i,chosen);
      if(i===1&&!chosen.personal)extras.forEach((r,j)=>{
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
  // Look dates up by global stage index, including in an isolated route.
  const dayIndex=new Map();
  const localClock=new Intl.DateTimeFormat("pt-PT",{timeZone:"Europe/London",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  // Approximate solar coordinates at the event, iterating in UTC minutes.
  // Standard sunrise/sunset altitude includes refraction and solar semidiameter.
  function sunMinute(midnight,point,sign){
    const rad=Math.PI/180,phi=point.lat*rad;
    let minute=720;
    for(let n=0;n<4;n++){
      const days=midnight/dayMs-10957.5+minute/1440;
      const mean=(280.460+0.9856474*days)*rad;
      const anomaly=(357.528+0.9856003*days)*rad;
      const lambda=mean+rad*(1.915*Math.sin(anomaly)+0.020*Math.sin(2*anomaly));
      const tilt=(23.439-0.0000004*days)*rad;
      const ra=Math.atan2(Math.cos(tilt)*Math.sin(lambda),Math.cos(lambda));
      const dec=Math.asin(Math.sin(tilt)*Math.sin(lambda));
      const eq=Math.atan2(Math.sin(mean-ra),Math.cos(mean-ra))/rad;
      const cosine=(Math.sin(-0.833*rad)-Math.sin(phi)*Math.sin(dec))/(Math.cos(phi)*Math.cos(dec));
      if(!(Math.abs(cosine)<=1))return NaN;
      minute=720-4*(point.lon+eq)+sign*4*Math.acos(cosine)/rad;
    }
    return Math.round(minute);
  }
  function sunRow(parent,part){
    const i=dayIndex.get(part.stageIndex);
    if(i==null||!part.pts?.length)return;
    const day=dateAt(i).getTime();
    const rise=sunMinute(day,part.pts[0],-1),set=sunMinute(day,part.pts.at(-1),1);
    const span=set-rise;
    if(!(span>0&&span<1440))return;
    const row=add(parent,"span",undefined,"sunRow");
    const start=localClock.format(day+rise*60000),end=localClock.format(day+set*60000);
    const duration=Math.floor(span/60)+" h "+String(span%60).padStart(2,"0")+" min";
    for(const text of ["↑ "+start,"↓ "+end,duration+" de luz"])add(row,"span",text);
    row.setAttribute("role","img");
    row.setAttribute("aria-label","Nascer do sol às "+start+" na partida, pôr do sol às "+end+" na chegada, "+duration+" de luz");
  }
  function dateLabel(part){
    const i=dayIndex.get(part.stageIndex);
    return i==null?"Sem data · fora do calendário":dateAt(i).toLocaleDateString("pt-PT",{timeZone:"UTC",weekday:"long",day:"numeric",month:"long"});
  }
  function markDay(index){
    const agenda=$("agenda");
    agenda.querySelectorAll("[data-stage].linked").forEach(d=>d.classList.remove("linked"));
    if(index==null)return;
    const day=agenda.querySelector('[data-stage="'+index+'"]');
    day?.classList.add("linked");
    return day;
  }
  function leaveFullScreen(){
    map.closePopup();
    if(document.body.classList.contains("immersive"))$("immersiveToggle").click();
  }
  function goToDay(part){
    leaveFullScreen();
    if($("agenda").hidden)document.querySelector('[data-tab="agenda"]').click();
    const day=markDay(part.stageIndex);
    if(day)requestAnimationFrame(()=>{
      day.focus({preventScroll:true});
      day.scrollIntoView({block:"center"});
    });
  }
  function updateDayLink(){
    const part=current?.stageIndex==null?null:stages[current.stageIndex];
    const back=$("dayLink");
    back.nextElementSibling?.classList.contains("sunRow")&&back.nextElementSibling.remove();
    back.hidden=!part;
    if(part){
      back.textContent=dateLabel(part)+" · Ver calendário ↑";
      back.onclick=()=>goToDay(part);
      const slot=document.createDocumentFragment();
      sunRow(slot,part);back.after(slot);
    }
    markDay(part?.stageIndex);
  }
  function showStageInfo(index,location){
    const part=stages[index];
    if(!part)return;
    const p=displayed(part);
    const card=el("div",undefined,"mapDay");
    card.style.setProperty("--trail",stageColor(part));
    add(card,"div",dateLabel(part),"mapDate");
    add(card,"strong",part.label);
    add(card,"div",names[part.trailId]);
    add(card,"div",fmt(p.k,1)+" km · "+(p.complete?"D+ "+fmt(p.up,0)+" m · D− "+fmt(p.down,0)+" m":"Desnível indisponível"),"mapStats");
    const [,estimate,format]=metricsList[4];
    add(card,"div",p.complete?"Tempo estimado · "+format(estimate(p)):"Tempo indisponível");
    sunRow(card,part);
    const actions=add(card,"div",undefined,"mapActions");
    add(actions,"button","Calendário").onclick=()=>goToDay(part);
    if(current.stageIndex!==index)add(actions,"button","Ver etapa").onclick=()=>{leaveFullScreen();showDay(part)};
    const bounds=$("map").getBoundingClientRect();
    const glass=$("imGlass").getBoundingClientRect();
    const full=document.body.classList.contains("immersive");
    const bottom=full&&glass.height?Math.min(bounds.height*.42,bounds.bottom-glass.top+6):25;
    L.popup({className:"stagePopup",maxWidth:Math.min(295,bounds.width-58),autoPanPaddingTopLeft:[10,full?65:12],autoPanPaddingBottomRight:[10,bottom],offset:[0,-6]})
      .setLatLng(location).setContent(card).openOn(map);
  }
  calendarBridge={showStageInfo,updateDayLink};
  function schedule(){
    map.closePopup();
    dayIndex.clear();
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
    const defaults=[];
    for(let i=slots;rests.size+defaults.length<free;i--)if(!rests.has(i))defaults.unshift(i);
    defaults.forEach(i=>rests.add(i));
    // Keep chosen dates even when temporarily previewing a longer route.
    const dated=[{title:"Voo de ida",detail:"Dia reservado",flight:true}];
    let cursor=0;
    for(let i=1;i<=slots;i++)dated.push(rests.has(i)?{title:"Descanso",rest:true}:tasks[cursor++]);
    dated.push({title:"Voo de regresso",detail:"Dia reservado",flight:true});
    const excess=tasks.slice(cursor);
    const warning=balance===-1?"Falta 1 dia antes do voo de regresso.":"Faltam "+(-balance)+" dias antes do voo de regresso.";
    const summary=stages.length+" a pé · "+transit+" em trânsito · "+free+" de descanso";
    planMetrics={transit,balance,dates:[...rests].sort((a,b)=>a-b)};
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
      for(const t of excess){
        const row=add(alert,t.part?"button":"div",t.title+" · "+t.detail);
        if(t.part){row.dataset.stage=t.part.stageIndex;row.onclick=()=>showDay(t.part)}
      }
    }

    {
      const panel=add(agenda,"details",undefined,"connections");
      panel.open=!!excess.length||keepOpen;
      add(panel,"summary","Transições e descanso");
      if(transfers.length)add(panel,"p","Reserva dias inteiros para mudar de percurso. Escolhe 0 se te deslocares num dia de caminhada.");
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
      const dates=[...rests];
      const section=add(panel,"div",undefined,"restDates");
      add(section,"strong",free===1?"1 dia de descanso":free+" dias de descanso");
      if(!free)add(section,"small","Não há dias livres com o plano atual.");
      dates.forEach((value,index)=>{
        const field=add(section,"label","Descanso "+(index+1),"field");
        const select=add(field,"select");
        select.id="restDate"+index;
        for(let i=1;i<=slots;i++){
          const text=["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"][dateAt(i).getUTCDay()]+" · "+dateAt(i).getUTCDate()+" de maio";
          const option=add(select,"option",text);
          option.value=i;
          option.disabled=i!==value&&rests.has(i);
        }
        select.value=value;
        select.onchange=()=>{
          const target=Number(select.value);
          if(!Number.isInteger(target)||target<1||target>slots||rests.has(target)){
            select.value=value;return;
          }
          dates[index]=target;
          const saved=config.restDates.slice(free).filter(i=>!dates.includes(i));
          config.restDates=[...dates,...saved];
          keepOpen=true;schedule();save();
          $("restDate"+index).focus({preventScroll:true});
        };
      });
      panel.ontoggle=()=>{if(panel.isConnected)keepOpen=panel.open};
    }
    const effortPanel=$("dailyEffort");
    if(effortPanel)effortPanel.replaceChildren();
    chart(effortPanel||agenda,dated);
    renderPlans();

    add(agenda,"p","↑ Nascer do sol na partida · ↓ Pôr do sol na chegada. Hora local da Escócia, com horizonte desimpedido.","sunKey");
    const week=add(agenda,"div",undefined,"week");
    dated.forEach(({title,detail,part,flight,rest},i)=>{
      const d=add(week,part?"button":"div",undefined,part?"day":"day extra");
      if(!i)d.style.setProperty("--first-day",(dateAt(0).getUTCDay()+6)%7+1);
      add(d,"time",date(i)).dateTime=dateAt(i).toISOString().slice(0,10);
      const body=add(d,"span",title);
      if(detail)add(body,"small",detail);
      if(flight)d.classList.add("flight");
      if(rest)d.classList.add("rest");
      if(part){
        dayIndex.set(part.stageIndex,i);
        d.dataset.stage=part.stageIndex;
        add(body,"small",metrics(displayed(part)));
        sunRow(body,part);
        d.onclick=()=>showDay(part);
      }
    });
    updateDayLink();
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
  if(config.smooth)$("smooth").value=config.smooth;
  $("smooth").addEventListener("change",()=>{config.smooth=$("smooth").value;schedule();save()});
  rebuild();
})().catch(err=>{$("brief").textContent="Não foi possível carregar os percursos. Verifica a ligação e os ficheiros GPX. "+(err.message||"")+"";console.error(err)});
