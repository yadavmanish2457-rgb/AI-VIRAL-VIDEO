import express from "express";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import {fileURLToPath} from "url";
import {execFile} from "child_process";
import {promisify} from "util";
import crypto from "crypto";
import multer from "multer";

dotenv.config();
const app=express();
const __dirname=path.dirname(fileURLToPath(import.meta.url));
const publicDir=path.join(__dirname,"public");
const outDir=path.join(__dirname,"generated");
fs.mkdirSync(outDir,{recursive:true});
const sampleDir=path.join(outDir,"samples"); fs.mkdirSync(sampleDir,{recursive:true});
const upload=multer({dest:sampleDir,limits:{fileSize:150*1024*1024}});
const exec=promisify(execFile);
app.use(express.json({limit:"2mb"}));
app.use(express.static(publicDir));
app.use("/generated",express.static(outDir));
app.get("/",(req,res)=>res.sendFile(path.join(publicDir,"index.html")));

const OPENAI=process.env.OPENAI_API_KEY;
const YT=process.env.YOUTUBE_API_KEY;
const YT_CLIENT_ID=process.env.YOUTUBE_CLIENT_ID;
const YT_CLIENT_SECRET=process.env.YOUTUBE_CLIENT_SECRET;
const YT_REDIRECT_URI=process.env.YOUTUBE_REDIRECT_URI||"";
const TOKENS_FILE=path.join(outDir,"youtube-oauth.json");
const region=process.env.REGION_CODE||"IN";
const lang=process.env.LANGUAGE||"hi";
const textModel=process.env.TEXT_MODEL||"gpt-5";
const imageModel=process.env.IMAGE_MODEL||"gpt-image-1";
const ttsModel=process.env.TTS_MODEL||"gpt-4o-mini-tts";
const voice=process.env.VOICE||"alloy";
const queries=(process.env.TREND_QUERIES||"AI,technology,money finance,gaming,education,motivation,smartphone").split(",").map(x=>x.trim()).filter(Boolean);

function jsonOut(x){return JSON.stringify(x);}
function safeName(s){return s.replace(/[^a-z0-9-_]+/gi,"-").slice(0,60).toLowerCase()||"video";}
function pick(obj){return obj?.output_text||obj?.choices?.[0]?.message?.content||"";}

async function openai(pathname,body){
  if(!OPENAI) throw new Error("OPENAI_API_KEY is missing. Add it to .env");
  const r=await fetch("https://api.openai.com"+pathname,{method:"POST",headers:{"Authorization":`Bearer ${OPENAI}`,"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!r.ok) throw new Error(`OpenAI ${r.status}: ${await r.text()}`);
  return r;
}

async function makeText(prompt){
  const r=await openai("/v1/responses",{model:textModel,input:prompt});
  return pick(await r.json());
}


async function ffmpegFrames(videoPath,dir){
  fs.mkdirSync(dir,{recursive:true});
  const pattern=path.join(dir,"frame-%02d.jpg");
  await exec("ffmpeg",["-y","-i",videoPath,"-vf","fps=1/4,scale=640:-2","-frames:v","6",pattern],{maxBuffer:1024*1024});
  return fs.readdirSync(dir).filter(x=>x.endsWith(".jpg")).sort().map(x=>path.join(dir,x));
}
function dataUrl(file){
  return "data:image/jpeg;base64,"+fs.readFileSync(file).toString("base64");
}
async function analyzeReferenceVideo(videoPath){
  if(!OPENAI) throw new Error("OPENAI_API_KEY is missing.");
  const dir=path.join(sampleDir,crypto.randomUUID());
  const frames=await ffmpegFrames(videoPath,dir);
  if(!frames.length) throw new Error("Could not extract frames from sample video.");
  const content=[
    {type:"input_text",text:`Analyze these frames from a reference short video. Do NOT copy its wording, exact shots, branding, music, or distinctive creative expression. Extract only high-level useful patterns. Return ONLY JSON with keys:
title_idea,hook_style,pacing,visual_style,editing_style,text_style,scene_plan,voice_style,improvements.
scene_plan must be exactly 6 objects with scene_goal, narration, image_prompt, duration_seconds. Make an original, better Hindi/Hinglish short-form concept on the same broad topic.`}
  ];
  for(const f of frames) content.push({type:"input_image",image_url:dataUrl(f),detail:"low"});
  const r=await openai("/v1/responses",{model:textModel,input:[{role:"user",content}]});
  const raw=pick(await r.json()).replace(/^```json|^```|```$/g,"").trim();
  const analysis=JSON.parse(raw);
  return {analysis,frames:frames.map(f=>"/generated/"+path.relative(outDir,f).replaceAll("\\","/"))};
}
async function searchWikimediaImages(query,limit=8){
  const u=new URL("https://commons.wikimedia.org/w/api.php");
  u.searchParams.set("action","query"); u.searchParams.set("generator","search");
  u.searchParams.set("gsrsearch",query); u.searchParams.set("gsrnamespace","6");
  u.searchParams.set("gsrlimit",String(limit)); u.searchParams.set("prop","imageinfo");
  u.searchParams.set("iiprop","url|extmetadata"); u.searchParams.set("iiurlwidth","900");
  u.searchParams.set("format","json"); u.searchParams.set("origin","*");
  const r=await fetch(u); if(!r.ok) throw new Error("Wikimedia image search failed.");
  const j=await r.json();
  return Object.values(j.query?.pages||{}).map(x=>({
    title:x.title, url:x.imageinfo?.[0]?.thumburl||x.imageinfo?.[0]?.url,
    source:"Wikimedia Commons",
    page:"https://commons.wikimedia.org/wiki/"+encodeURIComponent(x.title.replaceAll(" ","_")),
    license:x.imageinfo?.[0]?.extmetadata?.LicenseShortName?.value||"Check source license"
  })).filter(x=>x.url);
}
async function getTrends(){
  if(!YT){
    return [
      {title:"AI agents and the future of everyday work",score:72,source:"Demo fallback"},
      {title:"New smartphone AI features people are testing",score:69,source:"Demo fallback"},
      {title:"Simple money habits that save more",score:65,source:"Demo fallback"},
      {title:"Study faster with active recall",score:61,source:"Demo fallback"}
    ];
  }
  const queriesList=queries;
  const now=Date.now(), after=new Date(now-7*86400000).toISOString();
  let all=[];
  for(const q of queriesList){
    const u=new URL("https://www.googleapis.com/youtube/v3/search");
    u.searchParams.set("part","snippet");u.searchParams.set("type","video");u.searchParams.set("order","viewCount");
    u.searchParams.set("publishedAfter",after);u.searchParams.set("maxResults","8");u.searchParams.set("regionCode",region);
    u.searchParams.set("relevanceLanguage",lang);u.searchParams.set("q",q);u.searchParams.set("key",YT);
    const sr=await fetch(u); if(!sr.ok) continue; const data=await sr.json();
    for(const item of data.items||[]){
      const id=item.id?.videoId; if(!id) continue;
      all.push({id,title:item.snippet.title,channel:item.snippet.channelTitle,publishedAt:item.snippet.publishedAt,query:q});
    }
  }
  const ids=[...new Set(all.map(x=>x.id))].slice(0,45);
  if(!ids.length) throw new Error("No YouTube trend results.");
  const u=new URL("https://www.googleapis.com/youtube/v3/videos");
  u.searchParams.set("part","snippet,statistics");u.searchParams.set("id",ids.join(","));u.searchParams.set("key",YT);
  const vr=await fetch(u); if(!vr.ok) throw new Error("YouTube videos.list failed");
  const vd=await vr.json();
  const scored=(vd.items||[]).map(v=>{
    const views=Number(v.statistics?.viewCount||0), age=Math.max(1,(now-new Date(v.snippet.publishedAt).getTime())/3600000);
    const velocity=views/age;
    return {id:v.id,title:v.snippet.title,channel:v.snippet.channelTitle,publishedAt:v.snippet.publishedAt,views,velocity,score:Math.min(99,Math.round(45+Math.log10(Math.max(views,1))*4+Math.log10(Math.max(velocity,1))*7))};
  }).sort((a,b)=>b.score-a.score);
  return scored.slice(0,12);
}


function youtubeAuthClient(){
  if(!YT_CLIENT_ID||!YT_CLIENT_SECRET||!YT_REDIRECT_URI)
    throw new Error("YouTube OAuth settings are missing. Add YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and YOUTUBE_REDIRECT_URI.");
  return Buffer.from(`${YT_CLIENT_ID}:${YT_CLIENT_SECRET}`).toString("base64");
}
function youtubeAuthUrl(){
  const params=new URLSearchParams({
    client_id:YT_CLIENT_ID,
    redirect_uri:YT_REDIRECT_URI,
    response_type:"code",
    access_type:"offline",
    prompt:"consent",
    scope:"https://www.googleapis.com/auth/youtube.upload"
  });
  return "https://accounts.google.com/o/oauth2/v2/auth?"+params.toString();
}
function saveYoutubeTokens(tokens){ fs.writeFileSync(TOKENS_FILE,JSON.stringify(tokens,null,2)); }
function loadYoutubeTokens(){ try{return JSON.parse(fs.readFileSync(TOKENS_FILE,"utf8"));}catch{return null;} }
async function refreshYoutubeToken(tokens){
  if(!tokens?.refresh_token) return tokens;
  const body=new URLSearchParams({
    client_id:YT_CLIENT_ID,client_secret:YT_CLIENT_SECRET,
    refresh_token:tokens.refresh_token,grant_type:"refresh_token"
  });
  const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});
  if(!r.ok) throw new Error("Could not refresh YouTube OAuth token.");
  const j=await r.json();
  tokens.access_token=j.access_token;
  if(j.expires_in) tokens.expires_at=Date.now()+j.expires_in*1000;
  saveYoutubeTokens(tokens);
  return tokens;
}
async function getYoutubeAccessToken(){
  let t=loadYoutubeTokens();
  if(!t) throw new Error("YouTube channel is not connected. Open /api/youtube/auth first.");
  if(t.expires_at && Date.now()>t.expires_at-60000) t=await refreshYoutubeToken(t);
  return t.access_token;
}
async function youtubeUpload(filePath,title,description,tags,privacyStatus="private"){
  const token=await getYoutubeAccessToken();
  const meta={snippet:{title:(title||"AI Viral Video").slice(0,100),description:description||"",tags:(tags||[]).slice(0,30),categoryId:"22"},status:{privacyStatus}};
  // Use resumable upload protocol.
  const session=await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",{
    method:"POST",
    headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json","X-Upload-Content-Type":"video/mp4","X-Upload-Content-Length":String(fs.statSync(filePath).size)},
    body:JSON.stringify(meta)
  });
  if(!session.ok) throw new Error("YouTube resumable upload session failed.");
  const uploadUrl=session.headers.get("location");
  const video=fs.readFileSync(filePath);
  const up=await fetch(uploadUrl,{method:"PUT",headers:{"Content-Type":"video/mp4","Content-Length":String(video.length)},body:video});
  if(!up.ok) throw new Error(`YouTube upload failed: ${up.status} ${await up.text()}`);
  return await up.json();
}

app.get("/api/health",(req,res)=>res.json({
  ok:true,
  openai:!!OPENAI,
  youtube:!!YT,
  ffmpeg:null,
  liveYouTubeDiscovery:!!YT,
  region,
  language:lang,
  queries:queriesList
}));
app.get("/api/trends",async(req,res)=>{
  try{res.json({ok:true,items:await getTrends()})}catch(e){res.status(500).json({ok:false,error:e.message})}
});



// ---------- Extended all-in-one app features ----------
const faceDir=path.join(outDir,"faces"); fs.mkdirSync(faceDir,{recursive:true});
const faceUpload=multer({dest:faceDir,limits:{fileSize:120*1024*1024}});

app.post("/api/research",async(req,res)=>{
  try{
    const topic=String(req.body.topic||"").trim();
    if(!topic) throw new Error("Topic is required.");
    const prompt=`Research-planning request for a video about: ${topic}
Return ONLY valid JSON with keys: topic, key_points, risks, suggested_sources, angle.
Use cautious language. Do not invent citations or pretend you browsed. key_points should be 6 concise points.`;
    const raw=(await makeText(prompt)).replace(/^```json|^```|```$/g,"").trim();
    res.json({ok:true,research:JSON.parse(raw)});
  }catch(e){res.status(500).json({ok:false,error:e.message})}
});

app.post("/api/long-generate",async(req,res)=>{
  const job=crypto.randomUUID(), dir=path.join(outDir,job); fs.mkdirSync(dir,{recursive:true});
  try{
    const topic=String(req.body.topic||"").trim();
    if(!topic) throw new Error("Topic is required.");
    const prompt=`Create a detailed Hindi/Hinglish YouTube long-form video plan about "${topic}".
Return ONLY valid JSON with keys title,hook,script,caption,hashtags,scenes.
script should be about 1300-1600 words for roughly 9-12 minutes of narration.
scenes must contain exactly 20 objects, each with narration,image_prompt,duration_seconds.
duration_seconds should total about 600 seconds. Keep claims cautious and do not copy other creators.`;
    const raw=(await makeText(prompt)).replace(/^```json|^```|```$/g,"").trim();
    const plan=JSON.parse(raw);
    if(!Array.isArray(plan.scenes)||plan.scenes.length<10) throw new Error("Long plan did not contain enough scenes.");
    const images=[];
    for(let i=0;i<plan.scenes.length;i++){
      const f=path.join(dir,`scene-${i+1}.png`);
      await generateImage(plan.scenes[i].image_prompt,f);
      images.push(f);
    }
    const audio=path.join(dir,"voice.mp3");
    await generateVoice(plan.script,audio);
    const out=path.join(dir,`${safeName(plan.title)}-long.mp4`);
    // Use per-scene durations; renderVideo uses 4.5s, so render a dedicated concat list.
    const list=path.join(dir,"long-list.txt");
    const esc=p=>p.replaceAll("'","'\\\\''");
    fs.writeFileSync(list,images.map((x,i)=>`file '${esc(x)}'\nduration ${Math.max(3,Math.min(60,Number(plan.scenes[i].duration_seconds)||30))}`).join("\n")+`\nfile '${esc(images.at(-1))}'`);
    await exec("ffmpeg",["-y","-f","concat","-safe","0","-i",list,"-i",audio,"-vf","scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,format=yuv420p","-r","30","-c:v","libx264","-preset","veryfast","-c:a","aac","-shortest",out],{maxBuffer:1024*1024});
    const rel=p=>"/generated/"+job+"/"+path.basename(p);
    res.json({ok:true,job,topic,plan,video:rel(out),audio:rel(audio),images:images.map(rel)});
  }catch(e){res.status(500).json({ok:false,error:e.message,job})}
});

app.post("/api/face/prepare",faceUpload.fields([{name:"photo",maxCount:1},{name:"video",maxCount:1},{name:"audio",maxCount:1}]),async(req,res)=>{
  try{
    const p=req.files?.photo?.[0],v=req.files?.video?.[0],a=req.files?.audio?.[0];
    if(!p&&!v) throw new Error("Face photo or talking video is required.");
    const id=crypto.randomUUID();
    const saved={id,mode:req.body.mode||"mixed"};
    if(p){const ext=path.extname(p.originalname||"")||".jpg";const dest=path.join(faceDir,id+"-photo"+ext);fs.renameSync(p.path,dest);saved.photo="/generated/faces/"+path.basename(dest)}
    if(v){const ext=path.extname(v.originalname||"")||".mp4";const dest=path.join(faceDir,id+"-video"+ext);fs.renameSync(v.path,dest);saved.video="/generated/faces/"+path.basename(dest)}
    if(a){const ext=path.extname(a.originalname||"")||".mp3";const dest=path.join(faceDir,id+"-audio"+ext);fs.renameSync(a.path,dest);saved.audio="/generated/faces/"+path.basename(dest)}
    // Real lip-sync requires an external consent-based provider. We intentionally do not fake it.
    saved.message=process.env.REPLICATE_API_TOKEN
      ?"Face asset saved. Lip-sync provider can be connected in the next production step."
      :"Face asset saved. Add REPLICATE_API_TOKEN to enable external lip-sync integration.";
    res.json({ok:true,...saved});
  }catch(e){res.status(400).json({ok:false,error:e.message})}
});

app.get("/api/youtube/auth",(req,res)=>{
  try{res.redirect(youtubeAuthUrl())}catch(e){res.status(500).send(e.message)}
});
app.get("/oauth2callback",async(req,res)=>{
  try{
    if(!req.query.code) return res.status(400).send("Missing OAuth code.");
    const body=new URLSearchParams({code:req.query.code,client_id:YT_CLIENT_ID,client_secret:YT_CLIENT_SECRET,redirect_uri:YT_REDIRECT_URI,grant_type:"authorization_code"});
    const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});
    const j=await r.json();
    if(!r.ok) return res.status(500).send(j.error_description||"OAuth token exchange failed.");
    j.expires_at=Date.now()+(j.expires_in||3600)*1000;
    saveYoutubeTokens(j);
    res.send("<h2>YouTube connected ✅</h2><p>You can close this page and return to AI Viral Studio.</p>");
  }catch(e){res.status(500).send(e.message)}
});
app.get("/api/youtube/status",(req,res)=>res.json({ok:true,connected:!!loadYoutubeTokens()}));


app.post("/api/reference/analyze",upload.single("video"),async(req,res)=>{
  try{
    if(!req.file) throw new Error("Sample video missing.");
    const result=await analyzeReferenceVideo(req.file.path);
    res.json({ok:true,...result});
  }catch(e){res.status(500).json({ok:false,error:e.message})}
});
app.get("/api/assets/search",async(req,res)=>{
  try{
    const q=String(req.query.q||"").trim();
    if(!q) throw new Error("Search query missing.");
    res.json({ok:true,items:await searchWikimediaImages(q,8)});
  }catch(e){res.status(500).json({ok:false,error:e.message})}
});

app.post("/api/plan",async(req,res)=>{
  try{
    const topic=req.body.topic||"AI technology";
    const prompt=`Create a factual short-form video plan in Hindi (simple Hinglish where natural) for this topic: ${topic}.
Return ONLY valid JSON with keys title,hook,script,caption,hashtags,scenes.
script must be 90-130 words. scenes must be an array of exactly 4 objects, each with narration and image_prompt.
Avoid unsupported claims. Do not copy another creator's wording.`;
    const raw=await makeText(prompt);
    const clean=raw.replace(/^```json|^```|```$/g,"").trim();
    res.json({ok:true,plan:JSON.parse(clean)});
  }catch(e){res.status(500).json({ok:false,error:e.message})}
});

async function generateImage(prompt,file){
  const r=await openai("/v1/images/generations",{model:imageModel,prompt:`Vertical social-media visual, cinematic, clean composition, no logos, no watermarks, no text unless absolutely necessary. ${prompt}`,size:"1024x1536",quality:"medium"});
  const j=await r.json(); const b64=j.data?.[0]?.b64_json;
  if(!b64) throw new Error("Image generation returned no image.");
  fs.writeFileSync(file,Buffer.from(b64,"base64"));
}

async function generateVoice(text,file){
  const r=await openai("/v1/audio/speech",{model:ttsModel,voice,input:text,instructions:"Natural energetic Hindi/Hinglish creator narration. Clear pronunciation and moderate pace.",response_format:"mp3"});
  fs.writeFileSync(file,Buffer.from(await r.arrayBuffer()));
}

async function renderVideo(images,audio,out){
  const list=path.join(outDir,`list-${crypto.randomUUID()}.txt`);
  const seconds=4.5;
  fs.writeFileSync(list,images.map(x=>`file '${x.replaceAll("'","'\\\\''")}'\nduration ${seconds}`).join("\n")+`\nfile '${images.at(-1).replaceAll("'","'\\\\''")}'`);
  try{
    await exec("ffmpeg",["-y","-f","concat","-safe","0","-i",list,"-i",audio,"-vf","scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,format=yuv420p","-r","30","-c:v","libx264","-preset","veryfast","-c:a","aac","-shortest",out],{maxBuffer:1024*1024});
  }finally{fs.rmSync(list,{force:true})}
}

app.post("/api/generate",async(req,res)=>{
  const job=crypto.randomUUID(), dir=path.join(outDir,job);fs.mkdirSync(dir,{recursive:true});
  try{
    let topic=req.body.topic;
    if(!topic){const t=await getTrends();topic=t[0].title}
    const plan=req.body.plan || JSON.parse((await makeText(`Return ONLY valid JSON. Make a 90-130 word Hindi/Hinglish short video plan for: ${topic}. Keys: title,hook,script,caption,hashtags,scenes. scenes exactly 4 objects with narration and image_prompt. Keep facts cautious.`)).replace(/^```json|^```|```$/g,"").trim());
    const images=[];
    for(let i=0;i<4;i++){const f=path.join(dir,`scene-${i+1}.png`);await generateImage(plan.scenes[i].image_prompt,f);images.push(f)}
    const audio=path.join(dir,"voice.mp3");await generateVoice(plan.script,audio);
    const out=path.join(dir,`${safeName(plan.title)}.mp4`);await renderVideo(images,audio,out);
    const rel=p=>"/generated/"+job+"/"+path.basename(p);
    res.json({ok:true,job,topic,plan,video:rel(out),audio:rel(audio),images:images.map(rel)});
  }catch(e){res.status(500).json({ok:false,error:e.message,job})}
});


app.post("/api/youtube/upload",async(req,res)=>{
  try{
    const videoPath=req.body.videoPath;
    if(!videoPath || !videoPath.startsWith("/generated/")) throw new Error("Invalid generated video path.");
    const filePath=path.join(outDir,videoPath.replace("/generated/",""));
    if(!fs.existsSync(filePath)) throw new Error("Generated video file not found.");
    const title=req.body.title||"AI Viral Video";
    const description=req.body.description||"Created with AI Viral Studio";
    const tags=Array.isArray(req.body.tags)?req.body.tags:[];
    const privacyStatus=["private","public","unlisted"].includes(req.body.privacyStatus)?req.body.privacyStatus:"private";
    const result=await youtubeUpload(filePath,title,description,tags,privacyStatus);
    res.json({ok:true,videoId:result.id,url:`https://www.youtube.com/watch?v=${result.id}`});
  }catch(e){res.status(500).json({ok:false,error:e.message})}
});


app.post("/api/editor/render",async(req,res)=>{
  try{
    const job=crypto.randomUUID(), dir=path.join(outDir,job);
    fs.mkdirSync(dir,{recursive:true});
    const scenes=Array.isArray(req.body.scenes)?req.body.scenes:[];
    if(!scenes.length) throw new Error("No scenes supplied.");
    const safeScenes=[];
    for(const sc of scenes){
      const rel=String(sc.image||"");
      if(!rel.startsWith("/generated/")) throw new Error("Invalid scene image.");
      const fp=path.join(outDir,rel.replace("/generated/",""));
      if(!fs.existsSync(fp)) throw new Error("Scene image not found.");
      const duration=Math.max(1,Math.min(15,Number(sc.duration)||4.5));
      const text=String(sc.text||"").replace(/[\r\n]/g," ").slice(0,180);
      safeScenes.push({fp,duration,text});
    }
    const list=path.join(dir,"timeline.txt");
    const escapeText=t=>t.replace(/\\/g,"\\\\").replace(/'/g,"\\'").replace(/:/g,"\\:").replace(/%/g,"\\%");
    fs.writeFileSync(list,safeScenes.map(sc=>`file '${sc.fp.replaceAll("'","'\\\\''")}'\nduration ${sc.duration}`).join("\n")+
      `\nfile '${safeScenes.at(-1).fp.replaceAll("'","'\\\\''")}'`);
    const out=path.join(dir,"edited-video.mp4");
    const vf="scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,format=yuv420p";
    await exec("ffmpeg",["-y","-f","concat","-safe","0","-i",list,"-vf",vf,"-r","30","-c:v","libx264","-preset","veryfast","-pix_fmt","yuv420p","-an",out],{maxBuffer:1024*1024});
    const rel=p=>"/generated/"+job+"/"+path.basename(p);
    res.json({ok:true,video:rel(out),job});
  }catch(e){res.status(500).json({ok:false,error:e.message})}
});

app.listen(process.env.PORT||3000,()=>console.log(`AI Viral Studio running on http://localhost:${process.env.PORT||3000}`));
