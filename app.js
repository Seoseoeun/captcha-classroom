"use strict";
// 자료: 사용자 제공 CAPTCHA 9장, Teachable Machine 모델 2개.
const PHOTOS = [
  {src:"assets/photo_01.jpg", bus:false},
  {src:"assets/photo_02.jpg", bus:true},
  {src:"assets/photo_03.jpg", bus:false},
  {src:"assets/photo_04.jpg", bus:true},
  {src:"assets/photo_05.jpg", bus:false},
  {src:"assets/photo_06.jpg", bus:false},
  {src:"assets/photo_07.jpg", bus:false},
  {src:"assets/photo_08.jpg", bus:false},
  {src:"assets/photo_09.jpg", bus:true}
];
const LAST = 8;
const LABEL_BUS = "버스 있음";
const LABEL_NO = "버스 없음";
const $ = id => document.getElementById(id);
const fmt = fraction => `${(fraction * 100).toFixed(1)}%`;
const label = bus => bus ? LABEL_BUS : LABEL_NO;
const state = {
  selected: new Set(), graded:false, models:{},
  predictions:{1:Array(9).fill(null),2:Array(9).fill(null)},
  preparing:{1:false,2:false}, ready:{1:false,2:false},
  evaluating:{1:false,2:false}
};
function notice(message) {
  const node = $("toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(notice.timer);
  notice.timer = setTimeout(() => node.classList.remove("show"), 2700);
}
function go(step) {
  document.querySelectorAll(".stage").forEach(section => section.hidden = section.id !== `step${step}`);
  document.querySelectorAll(".step").forEach(button => {
    const active = Number(button.dataset.step) === step;
    button.classList.toggle("active", active);
    if(active) button.setAttribute("aria-current", "step");
    else button.removeAttribute("aria-current");
  });
  if(step === 2 || step === 3) void prepare(step - 1);
  if(step === 4) updateComparison();
  window.scrollTo(0,0);
}
function createCaptcha() {
  const grid = $("manualGrid");
  grid.replaceChildren();
  PHOTOS.forEach((photo,i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tile";
    button.setAttribute("aria-label", `${i+1}번 사진`);
    button.setAttribute("aria-pressed", "false");
    button.innerHTML = `<img src="${photo.src}" alt="${i+1}번 사진"><span class="tile-index">${i+1}</span><span class="tick">✓</span>`;
    button.addEventListener("click", () => {
      if(state.graded) return;
      if(state.selected.has(i)) state.selected.delete(i);
      else state.selected.add(i);
      const selected = state.selected.has(i);
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    grid.append(button);
  });
}
function grade() {
  if(state.graded) return;
  if(state.selected.size === 0) { notice("사진을 선택해 주세요."); return; }
  state.graded = true;
  let correct = 0;
  PHOTOS.forEach((photo,i) => {
    const selected = state.selected.has(i);
    if(selected === photo.bus) correct++;
    const tile = $("manualGrid").children[i];
    tile.classList.add(selected === photo.bus ? "correct-tile" : "incorrect-tile");
  });
  $("answerFeedback").hidden = false;
  $("manualSummary").textContent = `9칸 중 ${correct}칸을 올바르게 판단했어요.`;
  $("manualScore").textContent = `${correct} / 9`;
  $("checkCaptcha").disabled = true;
}
function resetCaptcha() {
  state.graded = false;
  state.selected.clear();
  $("answerFeedback").hidden = true;
  $("checkCaptcha").disabled = false;
  createCaptcha();
}
function createModelGrids() {
  for(const n of [1,2]) {
    const grid = $(`modelGrid${n}`);
    grid.replaceChildren();
    PHOTOS.forEach((photo,i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `model-card ${i===LAST ? "student-card" : ""}`;
      button.disabled = true;
      button.dataset.index = String(i);
      button.innerHTML = `<img src="${photo.src}" alt="${i+1}번 사진"><div class="model-card-body"><strong>${i+1}번</strong><span class="card-state">${i===LAST ? "검증하기" : "—"}</span></div>`;
      if(i===LAST) button.addEventListener("click", () => void verifyLast(n));
      grid.append(button);
    });
  }
}
function status(n, message="") {
  const node=$(`modelStatus${n}`);
  node.hidden = !message;
  node.textContent = message;
}
function modelError(n, error) {
  console.error(error);
  status(n, "모델 오류");
  $(`retryAuto${n}`).hidden = false;
}
async function imageReady(img) {
  if(img.complete && img.naturalWidth) return;
  if(img.complete && !img.naturalWidth) throw new Error("이미지를 열 수 없습니다.");
  await new Promise((resolve, reject) => {
    img.addEventListener("load",resolve,{once:true});
    img.addEventListener("error",()=>reject(new Error("이미지를 열 수 없습니다.")),{once:true});
  });
}
async function loadModel(n) {
  if(state.models[n]) return state.models[n];
  if(!window.tmImage || !window.tf) throw new Error("AI 라이브러리를 불러오지 못했습니다.");
  const dir = n===1 ? "models/limited/" : "models/enriched/";
  const m = await window.tmImage.load(`${dir}model.json`, `${dir}metadata.json`);
  const names = m.getClassLabels();
  if(!names.includes(LABEL_BUS) || !names.includes(LABEL_NO)) throw new Error("모델 레이블 오류");
  state.models[n] = m;
  return m;
}
async function evaluate(n, i, model) {
  const card = $(`modelGrid${n}`).children[i];
  const img = card.querySelector("img");
  await imageReady(img);
  const raw = await model.predict(img);
  const scores = Object.fromEntries(raw.map(x => [x.className,x.probability]));
  if(!Number.isFinite(scores[LABEL_BUS]) || !Number.isFinite(scores[LABEL_NO])) throw new Error("모델 예측 오류");
  const bus = scores[LABEL_BUS] >= scores[LABEL_NO];
  const correct = bus === PHOTOS[i].bus;
  const result={bus,correct};
  state.predictions[n][i]=result;
  card.classList.add("checked",correct ? "prediction-right" : "prediction-wrong");
  const body = card.querySelector(".model-card-body");
  body.querySelector(".card-state")?.remove();
  body.querySelectorAll(".prediction-line").forEach(x=>x.remove());
  for(const [key,value] of [["AI 예측", label(bus)], ["실제 정답",label(PHOTOS[i].bus)],["판정",correct?"정답 ✓":"오답 ✕"]]){
    const span=document.createElement("span");span.className="prediction-line";
    span.textContent=`${key}: ${value}`;body.append(span);
  }
  card.setAttribute("aria-label",`${i+1}번, AI 예측 ${label(bus)}, ${correct?"정답":"오답"}`);
  return result;
}
async function prepare(n) {
  if(state.preparing[n] || state.ready[n]) return;
  state.preparing[n]=true;
  $(`retryAuto${n}`).hidden=true;
  status(n,"분석 중…");
  try {
    if(location.protocol==="file:") throw new Error("웹서버 실행이 필요합니다.");
    const model = await loadModel(n);
    for(let i=0;i<LAST;i++){
      if(!state.predictions[n][i]) await evaluate(n,i,model);
    }
    state.ready[n]=true;
    status(n);
    const last=$(`modelGrid${n}`).children[LAST];
    if(!state.predictions[n][LAST]){
      last.disabled=false;
      const stateText=last.querySelector(".card-state");
      if(stateText) stateText.textContent="검증하기 →";
    }
  } catch(error){modelError(n,error);} finally {state.preparing[n]=false;updateComparison();}
}
async function verifyLast(n) {
  if(!state.ready[n] || state.evaluating[n] || state.predictions[n][LAST])return;
  state.evaluating[n]=true;
  const card=$(`modelGrid${n}`).children[LAST];
  card.disabled=true;
  status(n,"검증 중…");
  try{
    const model=await loadModel(n);
    await evaluate(n,LAST,model);
    status(n);
    const count=state.predictions[n].filter(x=>x?.correct).length;
    $(`resultPanel${n}`).hidden=false;
    $(`score${n}`).textContent=`${count} / 9 (${fmt(count/9)})`;
    updateComparison();
  }catch(error){modelError(n,error);card.disabled=false;}
  finally{state.evaluating[n]=false;}
}
function updateComparison() {
  for(const n of [1,2]){
    const results=state.predictions[n];
    if(results.every(Boolean)){
      const correct=results.filter(x=>x.correct).length;
      $(`compareScore${n}`).textContent=fmt(correct/9);
      $(`compareCount${n}`).textContent=`${correct} / 9`;
      $(`bar${n}`).style.width=fmt(correct/9);
      $(`barLabel${n}`).textContent=fmt(correct/9);
    } else {
      $(`compareScore${n}`).textContent="—";
      $(`compareCount${n}`).textContent="— / 9";
      $(`bar${n}`).style.width="0%";
      $(`barLabel${n}`).textContent="—";
    }
  }
}
function restart(){
  resetCaptcha();
  state.predictions={1:Array(9).fill(null),2:Array(9).fill(null)};
  state.ready={1:false,2:false};
  state.preparing={1:false,2:false};
  state.evaluating={1:false,2:false};
  createModelGrids();
  for(const n of [1,2]){
    $(`resultPanel${n}`).hidden=true;
    $(`retryAuto${n}`).hidden=true;
    status(n);
  }
  updateComparison();go(1);
}
window.addEventListener("DOMContentLoaded",()=>{
  createCaptcha();createModelGrids();
  document.querySelectorAll("[data-step]").forEach(x=>x.addEventListener("click",()=>go(Number(x.dataset.step))));
  $("checkCaptcha").addEventListener("click",grade);
  $("resetCaptcha").addEventListener("click",resetCaptcha);
  $("restartAll").addEventListener("click",restart);
  for(const n of [1,2]) $(`retryAuto${n}`).addEventListener("click",()=>void prepare(n));
  updateComparison();
});