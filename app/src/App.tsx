import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient, abi } from 'genlayer-js'
import { studionet } from 'genlayer-js/chains'

const CONTRACT = '0x7d8EBCe7f1E7f462e118a52aB1404deF0B957f59' as const
const EXPLORER = 'https://explorer-studio.genlayer.com'
const CHAIN_HEX = '0xf22f' // 61999
const STUDIO_FAUCET = 'https://studio.genlayer.com' // StudioNet faucet is built-in: 💧 button in the Studio account selector (docs.genlayer.com/developers/networks)
const RPC = 'https://studio.genlayer.com/api'
const WC_PROJECT_ID = '5194488ab401df6dd9c95f1e360d29b4' // public, same as Tavern Judge; add app-delta-gray-10.vercel.app in Reown allowed domains
const GEN = 10n ** 18n

type CardT = { card_id:number; owner:string; pack_id:number; rarity:string; position:string; archetype:string; club:string; speed:number; power:number; luck:number; jurus:string; status:string; listing_id:number }
type ListingT = { listing_id:number; card_id:number; seller:string; price:string; status:string; buyer:string }
type Pending = { packId:number|null; type:string; secret:string; commitment:string; account:string; at:number }
// Dedupe pending secrets by commitment (sha256 of secret): the same secret
// must never appear twice. Merge keeps a known packId over an unknown one.
const dedupePending=(list:Pending[]):Pending[]=>{
  const by=new Map<string,Pending>()
  for(const e of list||[]){if(!e?.secret||!e?.commitment)continue;const k=String(e.commitment).toLowerCase();const old=by.get(k)
    if(!old)by.set(k,{...e,commitment:k})
    else by.set(k,{...old,...e,packId:old.packId??e.packId,secret:old.secret,commitment:k,at:Math.min(old.at||e.at,e.at||old.at)})}
  return [...by.values()]
}
const readClient:any = createClient({ chain: studionet as any })
const short=(a?:string)=>a?`${a.slice(0,6)}…${a.slice(-4)}`:'—'
const fmtGen=(wei:string|bigint)=>{const v=BigInt(wei||'0');const w=v/GEN;const f=(v%GEN).toString().padStart(18,'0').replace(/0+$/,'');return f?`${w}.${f.slice(0,6)}`:`${w}`}
const parseGen=(s:string):bigint=>{const[w,f='']=s.trim().split('.');if(!/^\d+$/.test(w)||(f&&!/^\d+$/.test(f)))throw new Error('Enter a valid GEN amount');return BigInt(w)*GEN+BigInt((f+'000000000000000000').slice(0,18)||'0')}
const normCard=(r:any):CardT=>({...r,card_id:Number(r.card_id),pack_id:Number(r.pack_id),speed:Number(r.speed),power:Number(r.power),luck:Number(r.luck),listing_id:Number(r.listing_id)})
const normListing=(r:any):ListingT=>({...r,listing_id:Number(r.listing_id),card_id:Number(r.card_id),price:String(r.price)})
const sha256=async(s:string)=>{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
const randSecret=()=>{const a=new Uint8Array(24);crypto.getRandomValues(a);return 'tfc-'+[...a].map(x=>x.toString(16).padStart(2,'0')).join('')}
const RARITY_EMOJI:Record<string,string>={COMMON:'⚪',RARE:'🔵',EPIC:'🟣',LEGENDARY:'🟡'}
const POS_EMOJI:Record<string,string>={GK:'🧤',DF:'🛡️',MF:'🎩',FW:'⚡',CAPTAIN:'🏴‍☠️'}
const COIN_VALUES:Record<string,number>={COMMON:10,RARE:30,EPIC:100,LEGENDARY:300}
// rate_formation returns {grade,note} but does NOT store it in contract
// state (only last_formation_at for the cooldown) — the grade lives in the
// tx receipt's leader result, so decode it from there. Handles both shapes:
// getTransaction (result.payload.raw byte array) and the address tx list
// (result = base64 with a 1-byte status prefix).
const decodeGrade=(tx:any):{grade:string;note:string}|null=>{
  const entries=tx?.consensus_data?.leader_receipt
  if(!Array.isArray(entries))return null
  for(const e of entries){
    if(e?.execution_result&&e.execution_result!=='SUCCESS')continue
    const r=e?.result; let bytes:Uint8Array|null=null
    try{
      if(Array.isArray(r?.payload?.raw))bytes=new Uint8Array(r.payload.raw)
      else{const b64=typeof r==='string'?r:r?.raw;if(typeof b64==='string'&&b64){const bin=atob(b64);const all=Uint8Array.from(bin,ch=>ch.charCodeAt(0));bytes=all[0]===0?all.slice(1):all}}
      if(!bytes||!bytes.length)continue
      const d:any=(abi as any).calldata.decode(bytes)
      const grade=d instanceof Map?d.get('grade'):d?.grade
      const note=d instanceof Map?d.get('note'):d?.note
      if(['S','A','B','C'].includes(grade))return{grade,note:String(note||'')}
    }catch{}
  }
  return null
}

function CardArt({c}:{c:CardT}){
  // Cartoon CSS/SVG character per position — no per-card AI images.
  const hue={GK:210,DF:150,MF:270,FW:20,CAPTAIN:45}[c.position]??45
  return <svg viewBox="0 0 200 150" className="cardArt" aria-hidden="true">
    <rect width="200" height="150" fill={`hsl(${hue} 45% 16%)`}/>
    <circle cx="100" cy="62" r="34" fill={`hsl(${hue} 70% 62%)`}/>
    <path d="M62 58 Q100 18 138 58 L138 44 Q100 8 62 44 Z" fill="#171C26"/>
    <rect x="72" y="58" width="56" height="16" rx="8" fill="#0B0E13"/>
    <circle cx="88" cy="66" r="4" fill="#F3E9D2"/><circle cx="112" cy="66" r="4" fill="#F3E9D2"/>
    <path d="M52 150 Q100 104 148 150 Z" fill={`hsl(${hue} 65% 42%)`}/>
    <circle cx="158" cy="122" r="17" fill="#F3E9D2"/><path d="M148 112 l10 8 10-8 M148 132 l10-8 10 8" stroke="#171C26" fill="none" strokeWidth="3"/>
    <text x="14" y="34" fontSize="26">{POS_EMOJI[c.position]||'⚽'}</text>
  </svg>
}
function PlayerCard({c,children,selected,onClick}:{c:CardT;children?:any;selected?:boolean;onClick?:()=>void}){
  return <div className={`pcard r-${c.rarity.toLowerCase()} ${selected?'sel':''}`} onClick={onClick}>
    <div className="pcardTop"><span>{RARITY_EMOJI[c.rarity]} {c.rarity}</span><span>#{c.card_id}</span></div>
    <CardArt c={c}/>
    <strong className="pcardName">{c.archetype}</strong>
    <div className="pcardClub">{c.position} · {c.club}</div>
    <div className="pcardStats"><span>SPD {c.speed}</span><span>POW {c.power}</span><span>LCK {c.luck}</span></div>
    <p className="pcardJurus">“{c.jurus}”</p>
    {children}
  </div>
}

const RARITY_FX:Record<string,{color:string;dur:number;particles:number}> = {
  COMMON:{color:'#F5F5F4',dur:1.7,particles:14},
  RARE:{color:'#3B82F6',dur:2.0,particles:18},
  EPIC:{color:'#A855F7',dur:2.4,particles:24},
  LEGENDARY:{color:'#F2C95C',dur:3.2,particles:30},
}
// Premium reveal show. Pure presentation: cards/rarity come from the
// contract after the reveal tx is finalized + pack status REVEALED.
// No reroll, no fake reveal, no extra transaction. Tap skips to final.
function RevealShow({cards,onClose,onAlbum}:{cards:CardT[];onClose:()=>void;onAlbum:()=>void}){
  const reduced=useMemo(()=>{try{return window.matchMedia('(prefers-reduced-motion: reduce)').matches}catch{return false}},[])
  const [skipped,setSkipped]=useState(reduced)
  const [done,setDone]=useState(reduced)
  const totalMs=reduced?0:Math.max(...cards.map((c,i)=>i*450+(RARITY_FX[c.rarity]?.dur||1.7)*1000))+350
  useEffect(()=>{if(done)return;const t=setTimeout(()=>setDone(true),totalMs);return()=>clearTimeout(t)},[done,totalMs])
  const skip=()=>{setSkipped(true);setDone(true)}
  const best=cards.some(c=>c.rarity==='LEGENDARY')?'LEGENDARY':cards.some(c=>c.rarity==='EPIC')?'EPIC':cards.some(c=>c.rarity==='RARE')?'RARE':'COMMON'
  return <div className={`revealOverlay fx-${best.toLowerCase()}${skipped?' skipped':''}`} role="dialog" aria-label="Pack reveal" onClick={()=>{if(!done)skip()}}>
    <div className="revealRays" aria-hidden="true"/>
    <h2 className="revealTitle">{done?'🎉 Pack opened!':'✨ Something is coming…'}</h2>
    <div className={`revealStage${cards.length>1?' multi':''}`}>
      {cards.map((c,i)=>{
        const fx=RARITY_FX[c.rarity]||RARITY_FX.COMMON
        const delay=i*0.45
        // Deterministic particle spread seeded by card id (visual only).
        const parts=Array.from({length:fx.particles},(_,k)=>{
          const seed=(c.card_id*97+k*57)%360; const dist=70+((c.card_id*31+k*43)%90)
          const rad=seed*Math.PI/180
          return {x:Math.cos(rad)*dist,y:Math.sin(rad)*dist-30,s:4+((k*7+c.card_id)%6),d:delay+fx.dur*0.72}
        })
        return <div key={c.card_id} className={`revealSlot r-${c.rarity.toLowerCase()}`} style={{['--rc' as any]:fx.color,['--dur' as any]:`${fx.dur}s`,['--delay' as any]:`${delay}s`}}>
          <div className="revealGlow" aria-hidden="true"/>
          <div className="mysteryCard" aria-hidden="true">
            <span className="mysteryBall">⚽</span><strong>TAVERN FC</strong><span>🎴</span>
            <svg className="cracks" viewBox="0 0 100 140" preserveAspectRatio="none" aria-hidden="true">
              <polyline points="50,8 44,34 56,52 42,78 54,104 46,132"/>
              <polyline points="44,34 24,48 12,44"/><polyline points="56,52 78,62 90,56"/>
              <polyline points="42,78 20,92 8,88"/><polyline points="54,104 76,116 88,110"/>
            </svg>
          </div>
          <div className="burst" aria-hidden="true">{parts.map((pt,k)=><i key={k} style={{['--x' as any]:`${pt.x}px`,['--y' as any]:`${pt.y}px`,width:pt.s,height:pt.s,animationDelay:`${pt.d}s`}}/>)}</div>
          <div className="revealReal"><PlayerCard c={c}/></div>
        </div>
      })}
    </div>
    {!done&&<p className="revealHint">Tap anywhere to skip</p>}
    {done&&<div className="revealBtns" onClick={e=>e.stopPropagation()}>
      <button className="primary" onClick={onAlbum}>📒 See in Album</button>
      <button onClick={onClose}>Keep opening packs</button>
    </div>}
  </div>
}

export default function App(){
  const [tab,setTab]=useState<'packs'|'album'|'team'|'market'|'how'>('packs')
  const [account,setAccount]=useState('')
  const [balance,setBalance]=useState<bigint|null>(null)
  const [cards,setCards]=useState<CardT[]>(()=>{try{return JSON.parse(localStorage.getItem('tavern-fc:cards')||'[]')}catch{return[]}})
  const [listings,setListings]=useState<ListingT[]>([])
  const [history,setHistory]=useState<ListingT[]>([])
  const [listingCards,setListingCards]=useState<Record<number,CardT>>({})
  const [coins,setCoins]=useState(0)
  const [counts,setCounts]=useState<any>(null)
  const [pending,setPending]=useState<Pending[]>(()=>{try{return dedupePending(JSON.parse(localStorage.getItem('tavern-fc:pending')||'[]'))}catch{return[]}})
  const [onchainPending,setOnchainPending]=useState<any[]>([])
  const [manualSecret,setManualSecret]=useState<Record<number,string>>({})
  const [revealed,setRevealed]=useState<CardT[]>([])
  const [revealShow,setRevealShow]=useState(false)
  const lastRevealFinalized=useRef(false)
  const [filter,setFilter]=useState('ALL')
  const [team,setTeam]=useState<number[]>([])
  const [grade,setGrade]=useState<any>(null)
  const [listPrice,setListPrice]=useState<Record<number,string>>({})
  const [busy,setBusy]=useState('')
  const [claiming,setClaiming]=useState(false)
  const [loadError,setLoadError]=useState('')
  const [notice,setNotice]=useState<{kind:'ok'|'err';text:string;hash?:string}|null>(null)
  const [musicOn,setMusicOn]=useState(false)
  const [faucetOpen,setFaucetOpen]=useState(false)
  const [walletOpen,setWalletOpen]=useState(false)
  const [pickerOpen,setPickerOpen]=useState(false)
  const [connecting,setConnecting]=useState('')
  const [chainReady,setChainReady]=useState(false)
  const pickerResolve=useRef<((a:string)=>void)|null>(null)
  const [copied,setCopied]=useState(false)
  const faucetRef=useRef<HTMLDivElement>(null)
  const walletRef=useRef<HTMLDivElement>(null)
  const [tourOpen,setTourOpen]=useState(()=>{try{return !localStorage.getItem('tavern-fc:tour-hide') && !new URLSearchParams(location.search).has('notour')}catch{return false}})
  const [tourStep,setTourStep]=useState(0)
  const [dontShow,setDontShow]=useState(false)
  const contentRef=useRef<HTMLDivElement>(null)
  const providerRef=useRef<any>(null); const wcRef=useRef<any>(null); const accountRef=useRef(''); const sessionKindRef=useRef('')
  const musicRef=useRef<any>(null); const noticeTimer=useRef<number|undefined>(undefined)
  const goTab=(k:typeof tab)=>{setTab(k);requestAnimationFrame(()=>contentRef.current?.scrollIntoView({behavior:'smooth',block:'start'}))}
  const closeTour=()=>{setTourOpen(false);try{dontShow?localStorage.setItem('tavern-fc:tour-hide','1'):localStorage.removeItem('tavern-fc:tour-hide')}catch{}}
  const showNotice=(kind:'ok'|'err',text:string,hash?:string)=>{setNotice({kind,text,hash});window.clearTimeout(noticeTimer.current);noticeTimer.current=window.setTimeout(()=>setNotice(null),15000)}
  const pendingRef=useRef<Pending[]>(pending)
  const savePending=(p:Pending[])=>{const d=dedupePending(p);pendingRef.current=d;setPending(d);try{localStorage.setItem('tavern-fc:pending',JSON.stringify(d))}catch{}}
  // Faucet dropdown (top-bar 💧): close on outside tap/click or Escape.
  useEffect(()=>{
    if(!faucetOpen&&!walletOpen)return
    const onPointerDown=(e:PointerEvent)=>{if(!faucetRef.current?.contains(e.target as Node))setFaucetOpen(false);if(!walletRef.current?.contains(e.target as Node))setWalletOpen(false)}
    const onKeyDown=(e:KeyboardEvent)=>{if(e.key==='Escape'){setFaucetOpen(false);setWalletOpen(false)}}
    document.addEventListener('pointerdown',onPointerDown)
    document.addEventListener('keydown',onKeyDown)
    return()=>{document.removeEventListener('pointerdown',onPointerDown);document.removeEventListener('keydown',onKeyDown)}
  },[faucetOpen,walletOpen])

  const toggleMusic=()=>{
    if(musicRef.current){window.clearInterval(musicRef.current.timer);musicRef.current.gain.gain.linearRampToValueAtTime(0,musicRef.current.ctx.currentTime+0.4);const ctx=musicRef.current.ctx;setTimeout(()=>ctx.close().catch(()=>{}),500);musicRef.current=null;setMusicOn(false);return}
    const Ctx=window.AudioContext||(window as any).webkitAudioContext; if(!Ctx){showNotice('err','WebAudio not available.');return}
    const ctx:AudioContext=new Ctx(); const gain=ctx.createGain(); gain.gain.value=0.04; gain.connect(ctx.destination)
    const melody=[392,440,523.25,440,392,349.23,392,293.66,392,0,440,523.25]; const bass=[98,0,130.81,0,98,0,146.83,0,98,0,130.81,0]; let step=0
    const pluck=(f:number,v:number,d:number,t:OscillatorType)=>{if(!f)return;const o=ctx.createOscillator();const g=ctx.createGain();o.type=t;o.frequency.value=f;g.gain.setValueAtTime(v,ctx.currentTime);g.gain.exponentialRampToValueAtTime(0.0001,ctx.currentTime+d);o.connect(g);g.connect(gain);o.start();o.stop(ctx.currentTime+d)}
    const tick=()=>{pluck(melody[step%melody.length],0.45,0.8,'triangle');pluck(bass[step%bass.length],0.3,1.2,'sine');step++}
    tick(); const timer=window.setInterval(tick,560); musicRef.current={ctx,timer,gain}; setMusicOn(true)
  }

  const load=useCallback(async(addr=account)=>{
    try{
      const c:any=await readClient.readContract({address:CONTRACT,functionName:'get_counts',args:[]}); setCounts(c)
      const total=Number(c.listings||0); const rows:any[]=[]
      for(let off=0;off<total;off+=50){const r:any=await readClient.readContract({address:CONTRACT,functionName:'get_listings',args:[BigInt(off),50n]});rows.push(...r)}
      const all=rows.map(normListing)
      const open=all.filter(l=>l.status==='OPEN').reverse(); setListings(open)
      const hist=all.filter(l=>l.status!=='OPEN').reverse().slice(0,20); setHistory(hist)
      const lc:Record<number,CardT>={}
      const cardIds=[...new Set([...open.slice(0,30),...hist].map(l=>l.card_id))]
      await Promise.all(cardIds.map(async id=>{try{lc[id]=normCard(await readClient.readContract({address:CONTRACT,functionName:'get_card',args:[BigInt(id)]}))}catch{}}))
      setListingCards(lc)
      if(addr){
        const mine:any=await readClient.readContract({address:CONTRACT,functionName:'get_cards_of',args:[addr,0n,50n]})
        const norm=mine.map(normCard); setCards(norm); try{localStorage.setItem('tavern-fc:cards',JSON.stringify(norm))}catch{}
        const cn:any=await readClient.readContract({address:CONTRACT,functionName:'get_coins',args:[addr]}); setCoins(Number(cn))
        // Recovery scan: committed packs owned by this wallet, even if the
        // browser secret entry was lost / another browser was used.
        const totalPacks=Number(c.packs||0); const minePacks:any[]=[]
        for(let id=Math.max(0,totalPacks-50);id<totalPacks;id++){try{const p:any=await readClient.readContract({address:CONTRACT,functionName:'get_pack',args:[BigInt(id)]});if(String(p.owner).toLowerCase()===addr.toLowerCase()&&p.status==='COMMITTED')minePacks.push(p)}catch{}}
        setOnchainPending(minePacks)
        // Reconcile local secrets against on-chain commitments: a guessed
        // packId can be claimed by two secrets when an earlier commit never
        // landed (picker bounce) and a retry took the same id. Only the
        // secret whose commitment matches on-chain can reveal that pack;
        // the other keeps its secret but loses the false packId (shown as
        // unknown, reveal disabled) instead of duplicating Pack #N.
        {
          const byCommit=new Map(minePacks.map((x:any)=>[String(x.commitment).toLowerCase(),Number(x.pack_id)]))
          const claimed=new Map(minePacks.map((x:any)=>[Number(x.pack_id),String(x.commitment).toLowerCase()]))
          // Also verify claimed ids that are not committed-mine (revealed /
          // someone else's): mismatch or already-revealed match cleans up.
          const revealedMine=new Set<string>()
          for(const e of pendingRef.current){
            if(e.account.toLowerCase()!==addr.toLowerCase()||e.packId===null||e.packId>=totalPacks||claimed.has(e.packId))continue
            try{const pk:any=await readClient.readContract({address:CONTRACT,functionName:'get_pack',args:[BigInt(e.packId)]})
              claimed.set(e.packId,String(pk.commitment).toLowerCase())
              if(String(pk.commitment).toLowerCase()===e.commitment.toLowerCase()&&pk.status!=='COMMITTED')revealedMine.add(e.commitment.toLowerCase())
            }catch{claimed.set(e.packId,'')}
          }
          let changed=false
          const next=pendingRef.current.filter(e=>!revealedMine.has(e.commitment.toLowerCase())).map(e=>{
            if(e.account.toLowerCase()!==addr.toLowerCase())return e
            const real=byCommit.get(e.commitment.toLowerCase())
            if(real!==undefined&&e.packId!==real){changed=true;return{...e,packId:real}}
            if(real===undefined&&e.packId!==null&&((claimed.has(e.packId)&&claimed.get(e.packId)!==e.commitment.toLowerCase())||e.packId>=totalPacks)){changed=true;return{...e,packId:null}}
            return e
          })
          if(changed||revealedMine.size)savePending(next)
        }
      }
      setLoadError('')
    }catch(e:any){setLoadError('StudioNet RPC is slow right now — showing last known data. Refresh in a bit.')}
  },[account])
  useEffect(()=>{load()},[load])

  // --- Wallet picker helpers (mobile fix) ---
  // Old flow always grabbed window.ethereum first, so on mobile Chrome a
  // previously-authorized MetaMask hijacked every Connect tap and OKX via
  // WalletConnect was unreachable. Now Connect ALWAYS opens this picker.
  const NO_AUTO='tavern-fc:no-autoconnect'
  const SESSION_KEY='tavern-fc:session'
  // A session is persisted ONLY after a fully successful connect
  // (account + wallet verified on StudioNet 61999). The header address
  // must always be backed by a live providerRef, otherwise commit/write
  // would bounce back to the wallet picker (regression 12 Dec).
  const saveSession=(kind:string,acct:string)=>{sessionKindRef.current=kind;try{localStorage.setItem(SESSION_KEY,JSON.stringify({kind,account:acct,chainId:61999}))}catch{}}
  const clearSession=()=>{sessionKindRef.current='';try{localStorage.removeItem(SESSION_KEY)}catch{}}
  const readSession=():{kind:string;account:string}|null=>{try{const j=JSON.parse(localStorage.getItem(SESSION_KEY)||'null');return j?.account&&j?.kind?j:null}catch{return null}}
  const setConnected=(acct:string,provider:any,kind:string)=>{providerRef.current=provider;accountRef.current=acct;sessionKindRef.current=kind;setAccount(acct)}
  // WalletConnect's eth_chainId returns a NUMBER (61999), injected wallets
  // return hex ('0xf22f'). Comparing raw values made a correct OKX session
  // look like wrong-chain, then cleanup disconnected it ('sambungan
  // terputus' regression 12 Dec). Always normalize before comparing.
  const chainIdOf=(v:any):number=>typeof v==='number'?v:typeof v==='string'?(v.startsWith('0x')?parseInt(v,16):parseInt(v,10)):NaN
  const wcAccounts=(wc:any):string[]=>{const a:string[]=wc?.accounts||[];if(a[0])return a;const ns=wc?.session?.namespaces?.eip155?.accounts||[];return ns.map((x:string)=>x.split(':')[2]).filter(Boolean)}
  const wcChainApproved=(wc:any)=>{const ns=wc?.session?.namespaces?.eip155;const chains:string[]=ns?.chains||(ns?.accounts||[]).map((x:string)=>x.split(':').slice(0,2).join(':'));return chains.includes('eip155:61999')}
  const clearStaleWalletStorage=()=>{
    try{Object.keys(localStorage).forEach(k=>{if(/^(wc@2:|walletconnect|WALLETCONNECT|@w3m|wagmi|reown)/i.test(k))localStorage.removeItem(k)})}catch{}
  }
  const injectedProviders=():{name:string;hint:string;provider:any}[]=>{
    const w=window as any; const out:{name:string;hint:string;provider:any}[]=[]; const seen=new Set<any>()
    const add=(name:string,hint:string,provider:any)=>{if(provider&&!seen.has(provider)){seen.add(provider);out.push({name,hint,provider})}}
    const label=(p:any)=>p?.isOkxWallet||p?.isOKExWallet?'OKX Wallet':p?.isMetaMask?'MetaMask':p?.isCoinbaseWallet?'Coinbase Wallet':p?.isTrust?'Trust Wallet':'Browser wallet'
    add('OKX Wallet','Wallet bawaan browser / ekstensi OKX',w.okxwallet)
    const eth=w.ethereum
    if(Array.isArray(eth?.providers))eth.providers.forEach((p:any)=>add(label(p),'Wallet bawaan browser ini',p))
    else if(eth)add(label(eth),'Wallet bawaan browser ini',eth)
    return out
  }
  const initWC=async():Promise<any>=>{
    if(wcRef.current)return wcRef.current
    const {EthereumProvider}=await import('@walletconnect/ethereum-provider')
    const wc:any=await EthereumProvider.init({projectId:WC_PROJECT_ID,chains:[61999],optionalChains:[61999],rpcMap:{61999:RPC},showQrModal:true,qrModalOptions:{themeMode:'dark'},optionalMethods:['wallet_addEthereumChain','wallet_switchEthereumChain','eth_sendTransaction','personal_sign'],metadata:{name:'Tavern FC',description:'Gacha cards at the tavern — GenLayer StudioNet testnet. Test GEN only, no real monetary value.',url:'https://app-delta-gray-10.vercel.app',icons:['https://app-delta-gray-10.vercel.app/og-image.jpg']}})
    wc.on?.('accountsChanged',(a:string[])=>{if(providerRef.current===wc&&a?.[0]){accountRef.current=a[0];setAccount(a[0])}})
    wc.on?.('disconnect',()=>{if(providerRef.current===wc){providerRef.current=null;accountRef.current='';clearSession();setChainReady(false);setAccount('')}})
    wc.on?.('chainChanged',(c:any)=>{if(providerRef.current===wc)setChainReady(chainIdOf(c)===61999)})
    wcRef.current=wc; return wc
  }
  const restoreSession=async():Promise<string>=>{
    const sess=readSession()
    if(sess?.kind==='walletconnect'){
      try{const wc=await initWC();const a=wcAccounts(wc)
        if(wc.session&&a.some(x=>x.toLowerCase()===sess.account.toLowerCase())){setConnected(sess.account,wc,'walletconnect');setChainReady(wcChainApproved(wc)&&chainIdOf(wc.chainId)===61999);return sess.account}
        if(wc.session&&a[0]){setConnected(a[0],wc,'walletconnect');saveSession('walletconnect',a[0]);setChainReady(wcChainApproved(wc)&&chainIdOf(wc.chainId)===61999);return a[0]}
      }catch{}
      return ''
    }
    // Injected: explicit saved session, or legacy migration ONLY when the
    // wallet is already authorized AND already on StudioNet 61999.
    // Never show a phantom address from eth_accounts alone.
    for(const o of injectedProviders()){
      try{
        const a:string[]=await o.provider.request({method:'eth_accounts'})
        if(!a?.[0])continue
        if(sess&&a[0].toLowerCase()!==sess.account.toLowerCase())continue
        const chain=await o.provider.request({method:'eth_chainId'}).catch(()=>null)
        if(!sess&&chainIdOf(chain)!==61999)continue
        setConnected(a[0],o.provider,'injected');setChainReady(chainIdOf(chain)===61999)
        if(!sess)saveSession('injected',a[0])
        o.provider.on?.('accountsChanged',(acc:string[])=>{if(providerRef.current===o.provider&&acc?.[0]){accountRef.current=acc[0];setAccount(acc[0]);saveSession('injected',acc[0])}})
        return a[0]
      }catch{}
    }
    if(sess?.kind==='injected')clearSession()
    return ''
  }
  useEffect(()=>{
    try{if(localStorage.getItem(NO_AUTO)&&!readSession())return}catch{}
    restoreSession().catch(()=>{})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[])
  const refreshBalance=useCallback(async(addr=account)=>{if(!addr){setBalance(null);return}try{const r=await fetch(RPC,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_getBalance',params:[addr,'latest']})});const j=await r.json();if(j.result)setBalance(BigInt(j.result))}catch{}},[account])
  useEffect(()=>{refreshBalance();const t=setInterval(()=>refreshBalance(),30000);return()=>clearInterval(t)},[refreshBalance])
  useEffect(()=>{if(account)load(account)},[account]) // eslint-disable-line

  const ensureChain=async(eth:any)=>{
    const current=chainIdOf(await eth.request({method:'eth_chainId'}).catch(()=>null))
    if(current===61999){setChainReady(true);return}
    const isWC=eth===wcRef.current||eth?.isWalletConnect
    if(isWC&&!wcChainApproved(eth)){
      // Session approved without StudioNet: sending wallet_add/switch over
      // WalletConnect makes OKX drop the session. Keep the account session
      // alive and guide a manual add + reconnect instead.
      setChainReady(false)
      throw new Error(`Wallet terhubung, tapi StudioNet belum disetujui di sesi ini. Tambah manual di aplikasi wallet: GenLayer StudioNet, chain ID 61999, RPC ${RPC}, simbol GEN — lalu Disconnect dan Connect lagi. Sesi kamu TIDAK diputus. Kalau OKX tidak bisa tambah jaringan custom, pakai MetaMask app.`)
    }
    try{await eth.request({method:'wallet_switchEthereumChain',params:[{chainId:CHAIN_HEX}]})}
    catch(switchErr:any){
      if(isWC){setChainReady(false);throw new Error(`Wallet belum mau pindah ke StudioNet. Tambah manual di aplikasi wallet: chain ID 61999, RPC ${RPC}, simbol GEN — lalu coba lagi. Sesi kamu TIDAK diputus. (${switchErr?.message||'chain switch failed'})`)}
      // Injected only: 4902/non-standard unknown-chain -> add, then switch.
      try{
        await eth.request({method:'wallet_addEthereumChain',params:[{chainId:CHAIN_HEX,chainName:'GenLayer StudioNet',nativeCurrency:{name:'GEN',symbol:'GEN',decimals:18},rpcUrls:[RPC],blockExplorerUrls:[EXPLORER]}]})
        await eth.request({method:'wallet_switchEthereumChain',params:[{chainId:CHAIN_HEX}]}).catch(()=>{})
      }catch(addErr:any){
        setChainReady(false)
        throw new Error(`Wallet belum mau pindah ke StudioNet. Tambah manual di wallet: chain ID 61999, RPC ${RPC}, simbol GEN — lalu coba lagi. (${addErr?.message||switchErr?.message||'chain switch failed'})`)
      }
    }
    const after=chainIdOf(await eth.request({method:'eth_chainId'}).catch(()=>null))
    if(after===61999){setChainReady(true);return}
    // WalletConnect switch is local to the provider; if the session approved
    // StudioNet the provider chainId is authoritative even if eth_chainId lags.
    if(isWC&&wcChainApproved(eth)&&chainIdOf(eth.chainId)===61999){setChainReady(true);return}
    setChainReady(false)
    throw new Error(`Wallet masih di chain ${Number.isNaN(after)?'tidak diketahui':after}, bukan StudioNet 61999. Pindah manual di wallet lalu coba lagi — sesi kamu TIDAK diputus.`)
  }
  // Connect ALWAYS shows the picker first (never silently grabs MetaMask).
  // Internal callers (faucet/write) await the picker's result.
  const connect=async():Promise<string>=>{
    if(accountRef.current&&providerRef.current)return accountRef.current
    const restored=await restoreSession().catch(()=> '')
    if(restored&&providerRef.current)return restored
    if(accountRef.current&&!providerRef.current){accountRef.current='';setAccount('')}
    setPickerOpen(true)
    return new Promise<string>(res=>{pickerResolve.current=res})
  }
  const settlePicker=(addr:string)=>{setPickerOpen(false);setConnecting('');pickerResolve.current?.(addr);pickerResolve.current=null}
  const connectWith=async(kind:'injected'|'walletconnect',injected?:any):Promise<string>=>{
    setConnecting(kind)
    try{
      try{localStorage.removeItem(NO_AUTO)}catch{}
      let eth:any; let accounts:string[]
      if(kind==='injected'){
        eth=injected||(window as any).ethereum
        if(!eth)throw new Error('Wallet browser tidak terdeteksi. Pakai WalletConnect di bawah ya.')
        accounts=await eth.request({method:'eth_requestAccounts'})
      }else{
        showNotice('ok','Membuka WalletConnect — pilih OKX Wallet / MetaMask app…')
        // Reuse a live session: disconnecting + wiping storage on every
        // explicit pick is what made OKX show 'sambungan terputus'.
        // Switching wallets goes through Disconnect/Ganti wallet first.
        eth=await initWC()
        accounts=wcAccounts(eth)
        if(!eth.session||!accounts[0]){
          try{accounts=await eth.enable()}
          catch(firstErr:any){
            if(eth.session){accounts=wcAccounts(eth)}
            else throw firstErr
          }
          if(!accounts?.[0])accounts=wcAccounts(eth)
        }
      }
      if(!accounts?.[0])throw new Error('Wallet tidak mengembalikan alamat. Coba lagi ya.')
      // Account session is established first and PRESERVED even if the
      // chain step fails — never disconnect a good session over chain.
      setConnected(accounts[0],eth,kind); saveSession(kind,accounts[0]); try{localStorage.removeItem(NO_AUTO)}catch{}
      showNotice('ok','Menyambungkan ke StudioNet (61999)…')
      try{await ensureChain(eth)}
      catch(chainErr:any){showNotice('err',chainErr?.message||'Belum di StudioNet — sesi tetap terhubung.');settlePicker(accounts[0]);return accounts[0]}
      showNotice('ok',`Terhubung ${short(accounts[0])} di StudioNet. 🎉`); settlePicker(accounts[0]); return accounts[0]
    }catch(e:any){
      // Failed connect: show the wallet choices again, and persist NOTHING.
      // WalletConnect writes pairing keys to localStorage during init/enable
      // even when the user rejects — wipe them so only a SUCCESSFUL connect
      // leaves a saved session behind.
      // Success = account AND wallet on StudioNet 61999 after auto
      // add/switch (ensureChain above). Wrong chain = failure: persist
      // nothing, show picker again. Injected permission is revoked too.
      // Only clean up when NO session was established. If a session exists
      // (e.g. chain step failed), keep it — disconnecting here caused the
      // OKX 'sambungan terputus' loop.
      if(kind==='walletconnect'&&!wcRef.current?.session){wcRef.current=null}
      else if(kind==='injected'){try{await injected?.request?.({method:'wallet_revokePermissions',params:[{eth_accounts:{}}]})}catch{}}
      if(!accountRef.current)providerRef.current=null
      const msg=e?.code===4001?'Koneksi ditolak di wallet. Pilih wallet lagi di bawah ya.':(e?.message||'Koneksi wallet gagal')
      showNotice('err',msg); setConnecting(''); setPickerOpen(true); return ''
    }
  }
  const resetWalletConnection=async()=>{
    try{await wcRef.current?.disconnect?.()}catch{}
    wcRef.current=null; providerRef.current=null; accountRef.current=''; clearSession(); clearStaleWalletStorage()
    try{localStorage.setItem(NO_AUTO,'1')}catch{}
    setAccount(''); setBalance(null); setChainReady(false)
    showNotice('ok','Koneksi lama dibersihkan. Sekarang pilih wallet yang benar 👇')
  }
  const disconnect=async(openPicker=false)=>{
    const prov=providerRef.current
    try{await prov?.disconnect?.()}catch{}
    // Injected wallets have no real disconnect: revoke permission if the
    // wallet supports it, and always block silent auto-reconnect.
    if(sessionKindRef.current==='injected'){try{await prov?.request?.({method:'wallet_revokePermissions',params:[{eth_accounts:{}}]})}catch{}}
    if(wcRef.current&&wcRef.current!==prov){try{await wcRef.current.disconnect()}catch{}}
    wcRef.current=null; providerRef.current=null; accountRef.current=''; clearSession(); clearStaleWalletStorage()
    try{localStorage.setItem(NO_AUTO,'1')}catch{}
    setAccount(''); setBalance(null); setWalletOpen(false); setChainReady(false)
    if(openPicker){connect()}else showNotice('ok','Wallet terputus. Tap Connect wallet untuk pilih wallet lain.')
  }
  const copyAddress=async()=>{
    try{await navigator.clipboard.writeText(account);setCopied(true);setTimeout(()=>setCopied(false),1600)}
    catch{showNotice('err','Copy failed — long-press the address to copy it.')}
  }
  const claimFaucet=async()=>{
    const addr=await connect(); if(!addr)return
    setClaiming(true)
    try{const r=await fetch(RPC,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'sim_fundAccount',params:[addr,10000000000000000000]})});const j=await r.json();if(j.error)throw new Error(j.error.message||'Faucet claim failed');showNotice('ok','💧 10 test GEN claimed. Testnet GEN only — no real monetary value.');setTimeout(()=>refreshBalance(addr),2500);setTimeout(()=>refreshBalance(addr),6000)}
    catch(e:any){showNotice('err',e?.message||'Faucet claim failed')}finally{setClaiming(false)}
  }
  const write=async(label:string,functionName:string,args:any[],value=0n)=>{
    const acct=await connect(); if(!acct)return null
    const eth=providerRef.current; if(!eth){showNotice('err','Wallet not connected — tap Connect wallet first.');return null}
    setBusy(`${label}…`)
    try{
      showNotice('ok',`${label}: switching wallet to StudioNet (61999)…`); await ensureChain(eth)
      // account MUST be an object {address}: a bare string made the SDK
      // simulate fee estimates from the zero address, so owner-only writes
      // (reveal_pack) failed estimation with 'Missing or invalid parameters'.
      const client:any=createClient({chain:studionet as any,account:{address:acct,type:'json-rpc'} as any,provider:eth})
      showNotice('ok',`${label}: estimating fees (AI writes can take a minute)…`)
      // Nondet writes (reveal_pack, rate_formation) MUST use the simulated
      // estimate: the generic preset underfunds them (~4x for a Club reveal)
      // and the tx then fails. Retry the estimate instead of falling back.
      const nondet=functionName==='reveal_pack'||functionName==='rate_formation'
      let est:any=null; let estErr:any=null
      for(let attempt=0;attempt<3&&!est;attempt++){
        try{est=await Promise.race([client.estimateTransactionFeesForWrite({account:{address:acct,type:'json-rpc'},address:CONTRACT,functionName,args,value}),new Promise((_,rej)=>setTimeout(()=>rej(new Error('fee-estimate-timeout')),90000))])}
        catch(e:any){estErr=e;if(attempt<2)showNotice('ok',`${label}: fee estimate retry ${attempt+2}/3…`)}
      }
      if(!est){if(nondet)throw new Error(`Fee estimate failed (${estErr?.shortMessage||estErr?.message||'timeout'}) — nothing was sent, your pack/secret are safe. Tap Reveal again.`);est=await client.estimateTransactionFees()}
      showNotice('ok',`${label}: check your wallet — signature popup should appear now 👛`)
      const hash=await client.writeContract({address:CONTRACT,functionName,args,value,fees:{distribution:est.distribution,feeValue:est.feeValue}})
      showNotice('ok',`${label} submitted — waiting for validators…`,hash)
      const receipt:any=await client.waitForTransactionReceipt({hash,waitUntil:'decided',retries:80,interval:3000})
      const exec=receipt?.txExecutionResultName||receipt?.executionResultName||''
      if(exec&&exec!=='FINISHED_WITH_RETURN')throw new Error(`${label} execution failed on-chain (${exec}) — state unchanged, safe to retry.`)
      if(functionName==='reveal_pack'){
        // Reveal animation only after finalization. If the finalization
        // wait times out, cards still show plainly (no animation).
        lastRevealFinalized.current=false
        showNotice('ok',`${label} decided — finalizing on-chain before the reveal show…`,hash)
        try{await client.waitForFinalization({hash,retries:100,interval:3000});lastRevealFinalized.current=true}catch{}
      }
      showNotice('ok',`${label} decided on-chain.`,hash); refreshBalance(acct); return hash
    }catch(e:any){showNotice('err',e?.shortMessage||e?.message||`${label} failed`);return null}
    finally{setBusy('')}
  }

  const findPackId=async(commitment:string,guess:number|null)=>{
    const c:any=await readClient.readContract({address:CONTRACT,functionName:'get_counts',args:[]})
    const total=Number(c.packs||0)
    for(let id=total-1;id>=Math.max(0,total-25);id--){
      try{const p:any=await readClient.readContract({address:CONTRACT,functionName:'get_pack',args:[BigInt(id)]});if(String(p.commitment).toLowerCase()===commitment)return id}catch{}
    }
    return guess
  }
  const commitPack=async(type:'PLAYER'|'CLUB'|'COIN')=>{
    const acct=await connect(); if(!acct)return
    const secret=randSecret(); const commitment=await sha256(secret)
    let guess:number|null=null
    try{const c:any=await readClient.readContract({address:CONTRACT,functionName:'get_counts',args:[]});guess=Number(c.packs||0)}catch{}
    const entry:Pending={packId:null,type:type==='COIN'?'PLAYER (coins)':type,secret,commitment,account:acct,at:Date.now()} // packId only after commitment proven on-chain; a guessed id created phantom Pack #8 rows when commit never landed
    savePending([entry,...pendingRef.current])
    const hash=type==='COIN'
      ? await write('Redeem coin pack','redeem_coin_pack',[commitment])
      : await write(`Commit ${type} pack`,'commit_pack',[type,commitment],type==='CLUB'?10n*GEN:2n*GEN)
    if(!hash){showNotice('err','Commit not confirmed — secret kept in pending packs below in case it landed on-chain. Refresh to check.');load(acct);return}
    const realId=await findPackId(commitment,null).catch(()=>null)
    savePending(pendingRef.current.map(x=>x.commitment===entry.commitment?{...x,packId:realId}:x))
    showNotice('ok',`Pack ${realId===null?'':('#'+realId+' ')}committed 🔒 Secret saved in this browser — reveal from this same device. Unrevealed packs forfeit after 7 days, no refund (anti re-roll).`)
    load(acct)
  }
  const revealPack=async(p:Pending)=>{
    if(p.packId===null){showNotice('err','Secret ini belum ketemu pack-nya on-chain (commit mungkin tidak landing). Secret tetap disimpan — refresh untuk cek lagi.');return}
    try{
      const pack:any=await readClient.readContract({address:CONTRACT,functionName:'get_pack',args:[BigInt(p.packId)]})
      if(String(pack.commitment).toLowerCase()!==p.commitment.toLowerCase()){showNotice('err',`Secret ini bukan untuk Pack #${p.packId} (commitment beda) — pakai baris Pack #${p.packId} yang lain, atau refresh biar daftarnya dibersihkan.`);load();return}
      if(pack.status!=='COMMITTED'){showNotice('err',`Pack #${p.packId} statusnya ${pack.status} on-chain, bukan awaiting reveal.`);load();return}
    }catch{showNotice('err',`Pack #${p.packId} tidak ditemukan on-chain — commit-nya mungkin tidak landing. Refresh, daftar pending akan dibersihkan; secret tetap tersimpan.`);load();return}

    const hash=await write(`Reveal pack #${p.packId}`,'reveal_pack',[BigInt(p.packId),p.secret])
    if(!hash)return // pending entry + secret kept for retry
    try{
      const pack:any=await readClient.readContract({address:CONTRACT,functionName:'get_pack',args:[BigInt(p.packId)]})
      if(pack.status!=='REVEALED'){showNotice('err',`Pack #${p.packId} is still ${pack.status} on-chain — secret kept below, tap Reveal again.`);load();return}
      const ids=String(pack.card_ids||'').split(',').filter(Boolean).map(Number)
      const got:CardT[]=[]
      for(const id of ids)got.push(normCard(await readClient.readContract({address:CONTRACT,functionName:'get_card',args:[BigInt(id)]})))
      setRevealed(got); if(lastRevealFinalized.current)setRevealShow(true); savePending(pendingRef.current.filter(x=>x.commitment!==p.commitment))
      showNotice('ok',`🎉 Pack opened: ${got.map(c=>`${c.rarity} ${c.archetype}`).join(', ')}. Seed proof is on-chain in pack #${p.packId}.`)
    }catch{showNotice('ok','Pack revealed — check your Album.')}
    load()
  }
  const revealManual=async(pack:any)=>{
    const secret=(manualSecret[Number(pack.pack_id)]||'').trim()
    if(!secret){showNotice('err','Paste the pack secret first (from Copy secret in the browser that committed it).');return}
    const entry:Pending={packId:Number(pack.pack_id),type:pack.pack_type,secret,commitment:String(pack.commitment),account:account,at:Date.now()}
    savePending([entry,...pendingRef.current.filter(x=>x.commitment!==entry.commitment)])
    await revealPack(entry)
  }
  const convertDup=async(c:CardT)=>{if(await write(`Convert duplicate #${c.card_id}`,'convert_duplicate',[BigInt(c.card_id)]))load()}
  const listCard=async(c:CardT)=>{
    try{const price=parseGen(listPrice[c.card_id]||'1');if(price<10n**15n||price>100n*GEN)throw new Error('Price must be 0.001–100 GEN')
      if(await write(`List card #${c.card_id}`,'list_card',[BigInt(c.card_id),price]))load()
    }catch(e:any){showNotice('err',e.message)}
  }
  const buyListing=async(l:ListingT)=>{if(await write(`Buy listing #${l.listing_id}`,'buy_card',[BigInt(l.listing_id)],BigInt(l.price))){showNotice('ok','Bought! Seller payout dispatched — lands after finalization.');load()}}
  const cancelListing=async(l:ListingT)=>{if(await write(`Cancel listing #${l.listing_id}`,'cancel_listing',[BigInt(l.listing_id)]))load()}
  // Restore the wallet's latest formation grade from its tx history, so a
  // rating survives refresh / shows up even if it was rated before this fix.
  const fetchLatestGrade=useCallback(async(addr:string)=>{
    if(!addr)return
    try{const cached=JSON.parse(localStorage.getItem(`tavern-fc:grade:${addr.toLowerCase()}`)||'null');if(cached?.grade)setGrade(cached)}catch{}
    try{
      const txs:any=await readClient.request({method:'sim_getTransactionsForAddress',params:[addr]})
      const arr=(Array.isArray(txs)?txs:[]).filter((t:any)=>String(t.to_address||'').toLowerCase()===CONTRACT.toLowerCase()&&String(t.from_address||'').toLowerCase()===addr.toLowerCase())
      for(const t of arr){const g=decodeGrade(t);if(g){const full={...g,hash:t.hash};setGrade(full);try{localStorage.setItem(`tavern-fc:grade:${addr.toLowerCase()}`,JSON.stringify(full))}catch{}return}}
    }catch{}
  },[])
  useEffect(()=>{if(account)fetchLatestGrade(account)},[account,fetchLatestGrade])
  const rateTeam=async()=>{
    if(team.length!==5){showNotice('err','Pick exactly 5 cards for your formation.');return}
    const hash=await write('Rate formation','rate_formation',[team.map(BigInt)])
    if(!hash)return
    // Grade is in the receipt, not contract state — decode and show it.
    for(let i=0;i<6;i++){
      try{const tx:any=await readClient.getTransaction({hash});const g=decodeGrade(tx)
        if(g){const full={...g,hash};setGrade(full);try{localStorage.setItem(`tavern-fc:grade:${account.toLowerCase()}`,JSON.stringify(full))}catch{}
          showNotice('ok',`🎓 Coach grade: ${g.grade} — ${g.note}`,hash);return}
      }catch{}
      await new Promise(r=>setTimeout(r,3000))
    }
    setGrade({note:'Formation rated on-chain, but the grade could not be read from the receipt yet — tap View rating tx, or reconnect the wallet to restore it. Cooldown 5 minutes between ratings.',hash})
  }
  const dupKeys=useMemo(()=>{const m=new Map<string,number>();cards.forEach(c=>{const k=c.archetype+'|'+c.rarity;m.set(k,(m.get(k)||0)+1)});return m},[cards])
  const isDup=(c:CardT)=>(dupKeys.get(c.archetype+'|'+c.rarity)||0)>1
  const visibleCards=cards.filter(c=>filter==='ALL'||c.rarity===filter)
  const tour=[
    {t:'⚽ Welcome to Tavern FC',b:'Cartoon football gacha cards at the bandit tavern. Collect players, build your five, trade in the market. StudioNet testnet — test GEN has no real monetary value.'},
    {t:'1 · Connect + faucet',b:'Connect your wallet (mobile browser works via WalletConnect), then tap the 💧 in the top bar and choose Get 10 test GEN.'},
    {t:'2 · Open a pack',b:'Player pack 2 GEN = 1 card. Club pack 10 GEN = 5 cards, guaranteed at least 1 Rare. Odds: Common 60% · Rare 28% · Epic 10% · Legendary 2%.'},
    {t:'3 · Commit → reveal',b:'Your browser locks a secret hash first, then you reveal. Rarity is deterministic from the seed — anyone can recompute it. AI only writes the funny jurus, it cannot upgrade rarity. Reveal within 7 days or the pack forfeits (anti re-roll).'},
    {t:'4 · Album, team, market',b:'Duplicates convert to tavern coins (100 = free Player pack). Pick 5 for an AI formation grade. List cards in the market — exact price, no fee, no admin.'},
  ]

  return <div className="app">
    <header className="topbar">
      <div className="brand"><img src="/mascot.webp" alt="Tavern FC mascot"/><div><strong>Tavern FC</strong><span>GenLayer StudioNet · testnet</span></div></div>
      <div className="topActions">
        <div className="faucetMenu" ref={faucetRef}>
          <button className="iconBtn" aria-haspopup="menu" aria-expanded={faucetOpen} aria-label="Test GEN faucet" title={account&&balance!==null&&balance<10n**18n?'Balance is low — get free test GEN':'Get test GEN'} onClick={()=>setFaucetOpen(o=>!o)}>💧{account&&balance!==null&&balance<10n**18n&&<span className="faucetDot" aria-hidden="true"/>}</button>
          {faucetOpen&&<div className="faucetDropdown" role="menu" aria-label="Test GEN faucet">
            <div className="faucetInfo">
              <strong>{account?`🪙 ${balance===null?'…':fmtGen(balance)} GEN`:'🪙 Need test GEN for packs?'}</strong>
              <span>Testnet GEN only — no real monetary value.{coins>0?` You have ${coins} tavern coins.`:''}{account&&balance!==null&&balance<10n**18n?' Balance is low — claim free test GEN 👇':''}</span>
            </div>
            <button className="primary faucetItem" role="menuitem" disabled={claiming} onClick={()=>{setFaucetOpen(false);claimFaucet()}}>{claiming?'Claiming…':'💧 Get 10 test GEN'}</button>
            <a className="faucetItem faucetLink" role="menuitem" href={STUDIO_FAUCET} target="_blank" rel="noreferrer" onClick={()=>setFaucetOpen(false)}>Studio faucet ↗</a>
          </div>}
        </div>
        <button className={`iconBtn${musicOn?' on':''}`} aria-pressed={musicOn} aria-label={musicOn?'Turn tavern music off':'Play tavern music'} title={musicOn?'Stop tavern music':'Tavern music'} onClick={toggleMusic}>{musicOn?'🔇':'🎵'}</button>
        <div className="walletMenu" ref={walletRef}>
          <button className="walletBtn" aria-haspopup={account?'menu':undefined} aria-expanded={account?walletOpen:undefined} onClick={()=>account?setWalletOpen(o=>!o):connect()}>{account?`${short(account)} ▾`:'Connect wallet'}</button>
          {account&&walletOpen&&<div className="walletDropdown" role="menu" aria-label="Wallet">
            <div className="walletInfo">
              <span className="walletLabel">Connected wallet</span>
              <strong className="walletAddr">{account}</strong>
              <span>🪙 {balance===null?'…':fmtGen(balance)} GEN · {chainReady?'GenLayer StudioNet (61999) ✅':'Belum di StudioNet ⚠️'}</span>
              <span>Testnet GEN only — no real monetary value.</span>
            </div>
            <button className="faucetItem" role="menuitem" onClick={copyAddress}>{copied?'✓ Copied':'📋 Copy address'}</button>
            <button className="faucetItem" role="menuitem" onClick={()=>disconnect(true)}>🔀 Ganti wallet</button>
            <button className="faucetItem disconnectBtn" role="menuitem" onClick={()=>disconnect()}>Disconnect</button>
          </div>}
        </div>
      </div>
    </header>

    {pickerOpen&&<div className="tourOverlay" role="dialog" aria-label="Pilih wallet" onClick={()=>settlePicker('')}>
      <div className="tourCard walletPicker" onClick={e=>e.stopPropagation()}>
        <h2>👛 Pilih wallet kamu</h2>
        <p>Di Chrome HP pilih <b>WalletConnect</b>, lalu tap <b>OKX Wallet</b> atau MetaMask app. Wallet browser cuma muncul kalau memang terpasang di browser ini.</p>
        {injectedProviders().map(o=><button key={o.name} className="walletOption" disabled={!!connecting} onClick={()=>connectWith('injected',o.provider)}>
          <strong>{o.name==='MetaMask'?'🦊':o.name==='OKX Wallet'?'⭕':'👛'} {o.name}</strong><span>{connecting==='injected'?'Menyambungkan…':o.hint}</span>
        </button>)}
        <button className="walletOption primaryOption" disabled={!!connecting} onClick={()=>connectWith('walletconnect')}>
          <strong>🔗 WalletConnect</strong><span>{connecting==='walletconnect'?'Membuka pilihan wallet…':'OKX Wallet, MetaMask app & wallet HP lain'}</span>
        </button>
        <p className="pickerHint">Jaringan: <b>GenLayer StudioNet</b> · chain ID 61999 · RPC {RPC} · GEN testnet, tanpa nilai uang asli. Kalau OKX menolak jaringan custom, tambah manual di OKX atau pakai MetaMask app — sesi tidak akan diputus paksa.</p>
        <p className="pickerHint">Selalu nyangkut ke wallet yang salah? <button className="linkBtn" onClick={resetWalletConnection}>Reset koneksi lama</button> lalu pilih lagi.</p>
        <div className="rowWrap tourBtns"><button onClick={()=>settlePicker('')}>Batal</button></div>
      </div>
    </div>}

    <section className="heroBanner" aria-label="Tavern FC">
      <img className="heroBannerImg" src="/hero-banner.jpg" alt=""/>
      <div className="heroShade"/>
      <div className="heroContent">
        <span className="pill">⚽ Gacha cards · honest odds</span>
        <h1>Open a pack.<br/>Collect the tavern.</h1>
        <p className="heroDesc">Robin Hood rules: fair for everyone, the tavern takes nothing.</p>
        <div className="heroBtns">
          <button className="primary" onClick={()=>goTab('packs')}>🎴 Open a pack</button>
          <button className="heroTour" onClick={()=>{setTourStep(0);setTourOpen(true)}}>🍻 Tour</button>
        </div>
      </div>
      <div className="stats heroStats">
        <span>🎴 {counts?Number(counts.cards):'—'} cards</span>
        <span>📦 {counts?Number(counts.packs):'—'} packs</span>
        <span>🏪 {listings.length} listings</span>
        <span>Odds 60 / 28 / 10 / 2</span>
      </div>
    </section>

    {loadError&&<div className="notice err" style={{position:'static'}}>{loadError}</div>}
    {account&&!chainReady&&<div className="notice err" style={{position:'static'}}>⚠️ Wallet terhubung ({short(account)}), tapi belum di <b>GenLayer StudioNet</b>. Tambah manual di aplikasi wallet: chain ID <b>61999</b>, RPC <b>{RPC}</b>, simbol <b>GEN</b>, lalu tap tombol ini. Sesi kamu tidak diputus. <button className="linkBtn" onClick={async()=>{try{await ensureChain(providerRef.current);showNotice('ok','Sudah di StudioNet 61999 🎉')}catch(e:any){showNotice('err',e?.message||'Belum bisa pindah jaringan')}}}>Coba pindah jaringan</button></div>}
    {busy&&<div className="notice" style={{position:'static'}}>⏳ {busy}</div>}

    <div ref={contentRef} style={{scrollMarginTop:76}}>
      <nav className="tabs">
        {([['packs','🎴 Packs'],['album','📒 Album'],['team','⚽ Team'],['market','🏪 Market'],['how','🍻 How']] as const).map(([k,label])=>
          <button key={k} className={tab===k?'active':''} onClick={()=>goTab(k)}>{label}</button>)}
        <button className="ghost" onClick={()=>load()}>↻ Refresh</button>
      </nav>

      {tab==='packs'&&<section>
        <div className="packSectionHead"><h2>Choose your pack</h2><span className="swipeHint">Swipe →</span></div>
        <div className="packRail" aria-label="Pack selection, swipe horizontally">
          <article className="packCard playerPack">
            <div className="packArt">
              <img src="/mascot.webp" alt=""/>
              <span className="packCount">1 CARD</span>
                          </div>
            <div className="packBody">
              <div className="packHead"><h2>Player pack</h2><p className="bigPrice">2 GEN</p></div>
              <p className="muted packMeta">1 footballer · Odds 60/28/10/2</p>
              <button className="primary wide packCommit" disabled={!!busy} onClick={()=>commitPack('PLAYER')}>Commit · 2 GEN</button>
            </div>
          </article>
          <article className="packCard clubPack">
            <div className="packArt">
              <img src="/hero-banner.jpg" alt=""/>
              <span className="packCount gold">5 CARDS</span>
                          </div>
            <div className="packBody">
              <div className="packHead"><h2>Club pack</h2><p className="bigPrice">10 GEN</p></div>
              <p className="muted packMeta">One cartoon club · <b>≥1 Rare guaranteed</b></p>
              <button className="primary wide packCommit" disabled={!!busy} onClick={()=>commitPack('CLUB')}>Commit · 10 GEN</button>
            </div>
          </article>
        </div>
        <details className="panel honestDetails">
          <summary>🔒 How commit–reveal keeps it honest <span>tap to expand</span></summary>
          <p className="muted">1) Your browser creates a secret and commits only its hash with exact payment. 2) You reveal the secret; rarity derives deterministically from seed = hash(secret + pack + owner + nonce), stored on-chain for anyone to recompute. 3) AI validators only write jurus flavor inside the rarity band. <b>Reveal within 7 days from this same browser</b> — unrevealed packs forfeit with no refund, so nobody can re-roll bad outcomes. Losing the browser secret forfeits the pack.</p>
        </details>
        {(coins>0)&&<div className="panel" style={{marginTop:12}}>
          {coins>=100&&<button className="primary" disabled={!!busy} onClick={()=>commitPack('COIN')}>🪙 Redeem 100 coins → free Player pack</button>}
          {coins<100&&<p className="muted">🪙 {coins}/100 tavern coins toward a free Player pack (convert duplicates in Album).</p>}
        </div>}
        {(pending.length>0||onchainPending.length>0)&&<div className="panel" style={{marginTop:12}}><h3>📦 Committed packs awaiting reveal</h3>
          {pending.map(p=><div key={p.commitment} className="rowBetween">
            <span>{p.packId===null?'Secret tersimpan · pack belum ketemu on-chain':`Pack #${p.packId}`} · {p.type} · {short(p.account)}</span>
            <span className="rowWrap">
              <button onClick={async()=>{try{await navigator.clipboard.writeText(p.secret);showNotice('ok','Secret copied — keep it safe, it reveals this pack.')}catch{showNotice('err','Copy failed')}}}>Copy secret</button>
              <button className="primary" disabled={!!busy||p.packId===null} onClick={()=>revealPack(p)}>🎉 Reveal</button>
            </span></div>)}
          {onchainPending.filter((p:any)=>!pending.some(x=>x.packId===Number(p.pack_id))).map((p:any)=><div key={p.pack_id} className="rowBetween">
            <span>Pack #{Number(p.pack_id)} · {p.pack_type} · on-chain, secret not in this browser</span>
            <span className="rowWrap">
              <input placeholder="Paste pack secret" value={manualSecret[Number(p.pack_id)]||''} onChange={e=>setManualSecret({...manualSecret,[Number(p.pack_id)]:e.target.value})} aria-label="Pack secret"/>
              <button className="primary" disabled={!!busy} onClick={()=>revealManual(p)}>🎉 Reveal</button>
            </span></div>)}
          <p className="muted">Reveal can take a minute while validators write the jurus lines. If it fails, nothing is lost — the pack stays committed and the secret stays here; just tap Reveal again.</p>
        </div>}
        {revealed.length>0&&<div style={{marginTop:14}}><h2>🎉 You got:</h2>
          <div className="cardGrid">{revealed.map((c,i)=><div key={c.card_id} className="flipIn" style={{animationDelay:`${i*0.18}s`}}><PlayerCard c={c}/></div>)}</div>
          <button onClick={()=>goTab('album')}>📒 See in Album</button>
        </div>}
      </section>}

      {tab==='album'&&<section>
        <div className="filters">{['ALL','COMMON','RARE','EPIC','LEGENDARY'].map(f=><button key={f} className={filter===f?'active':''} onClick={()=>setFilter(f)}>{f==='ALL'?'All':`${RARITY_EMOJI[f]} ${f}`}</button>)}
          <span className="muted" style={{alignSelf:'center'}}>{account?`${cards.length} cards · 🪙 ${coins} coins`:'Connect wallet to see your album'}</span></div>
        {visibleCards.length===0?<div className="empty">{account?'No cards yet — open a pack! 🎴':'Connect your wallet, claim test GEN, open your first pack.'}</div>
        :<div className="cardGrid">{visibleCards.map(c=><PlayerCard key={c.card_id} c={c}>
          <div className="cardActions">
            {c.listing_id>0?<span className="badge ready">🏪 Listed #{c.listing_id}</span>:<>
              <span className="rowWrap"><input inputMode="decimal" value={listPrice[c.card_id]??'1'} onChange={e=>setListPrice({...listPrice,[c.card_id]:e.target.value})} aria-label="List price GEN"/><span className="muted">GEN</span>
              <button disabled={!!busy} onClick={()=>listCard(c)}>List</button></span>
              {isDup(c)&&<button disabled={!!busy} onClick={()=>convertDup(c)}>♻️ Duplicate → {COIN_VALUES[c.rarity]} coins</button>}
            </>}
          </div></PlayerCard>)}</div>}
      </section>}

      {tab==='team'&&<section>
        <div className="panel"><h2>⚽ Your tavern five</h2>
          <p className="muted">Tap 5 of your cards, then let the tavern coach AI grade chemistry S/A/B/C. No stakes, 5-minute cooldown. Selected: <b>{team.length}/5</b></p>
          <button className="primary" disabled={!!busy||team.length!==5} onClick={rateTeam}>🎓 Rate formation</button>
          {grade&&<div className="gradeBox">{grade.grade&&<div className="gradeLetter">{grade.grade}</div>}<p>{grade.note}</p>{grade.hash&&<a href={`${EXPLORER}/tx/${grade.hash}`} target="_blank" rel="noreferrer">View rating tx ↗</a>}</div>}
        </div>
        {cards.length===0?<div className="empty" style={{marginTop:12}}>No cards yet — open a Club pack for an instant five! 🏟️</div>
        :<div className="cardGrid" style={{marginTop:12}}>{cards.map(c=><PlayerCard key={c.card_id} c={c} selected={team.includes(c.card_id)}
          onClick={()=>setTeam(team.includes(c.card_id)?team.filter(x=>x!==c.card_id):team.length<5?[...team,c.card_id]:team)}>
          <div className="cardActions"><span className="badge">{team.includes(c.card_id)?'✅ In formation':'Tap to pick'}</span></div></PlayerCard>)}</div>}
      </section>}

      {tab==='market'&&<section>
        <p className="muted">Exact-price listings, no tavern fee, no admin. Seller payout is dispatched on buy and lands after finalization.</p>
        {listings.length===0?<div className="empty">No open listings — list a card from your Album 🏪</div>
        :<div className="cardGrid">{listings.map(l=>{const c=listingCards[l.card_id];const mine=account&&l.seller.toLowerCase()===account.toLowerCase()
          return <div key={l.listing_id}>{c?<PlayerCard c={c}>
            <div className="cardActions"><strong>{fmtGen(l.price)} GEN</strong><span className="muted">seller {short(l.seller)}</span>
            {mine?<button disabled={!!busy} onClick={()=>cancelListing(l)}>Cancel listing</button>
                 :<button className="primary" disabled={!!busy} onClick={()=>buyListing(l)}>Buy · {fmtGen(l.price)} GEN</button>}</div>
          </PlayerCard>:<div className="panel">Listing #{l.listing_id} · card #{l.card_id} · {fmtGen(l.price)} GEN</div>}</div>})}</div>}
        <div className="panel historyPanel">
          <h3>🧾 Recent sales &amp; listing history</h3>
          {history.length===0?<p className="muted">No completed listings yet — sold and cancelled listings will show here.</p>
          :<div className="historyList">{history.map(l=>{const c=listingCards[l.card_id]
            const acct=account.toLowerCase()
            const mine=!!account&&(l.seller.toLowerCase()===acct||l.buyer?.toLowerCase()===acct)
            const tag=!account?'':l.status==='SOLD'&&l.seller.toLowerCase()===acct?'🎉 You sold this':l.status==='SOLD'&&l.buyer?.toLowerCase()===acct?'🛒 You bought this':l.seller.toLowerCase()===acct?'Your listing':''
            return <div key={l.listing_id} className={`historyRow${mine?' mine':''}`}>
              <span className={`badge ${l.status==='SOLD'?'settled':'refunded'}`}>{l.status==='SOLD'?'✅ SOLD':'↩️ CANCELLED'}</span>
              <span className="historyCard">{c?<>{RARITY_EMOJI[c.rarity]} <b>{c.archetype}</b> <span className="muted">{c.rarity} · {c.position} · {c.club} · #{c.card_id}</span></>:<>Card #{l.card_id}</>}</span>
              <strong className="historyPrice">{fmtGen(l.price)} GEN</strong>
              <span className="muted historyParties">{short(l.seller)}{l.status==='SOLD'?<> → {short(l.buyer)}</>:''} · listing #{l.listing_id}</span>
              {tag&&<span className="badge ready">{tag}</span>}
            </div>})}</div>}
          <p className="muted historyNote">Straight from contract listings — newest first. Seller payout is dispatched on buy and lands after finalization.</p>
        </div>
      </section>}

      {tab==='how'&&<section className="panel">
        <h2>🍻 How Tavern FC works</h2>
        <ol className="howList">
          <li><b>Connect + faucet.</b> Mobile browser via WalletConnect or desktop extension; tap the 💧 in the top bar for 10 test GEN (or the official Studio faucet).</li>
          <li><b>Commit a pack.</b> Player 2 GEN/1 card, Club 10 GEN/5 cards with ≥1 Rare guaranteed. Odds 60/28/10/2, exact price only.</li>
          <li><b>Reveal within 7 days</b> from the same browser. Rarity is deterministic from the on-chain seed; AI writes jurus only. Unrevealed = forfeited, no refund (anti re-roll).</li>
          <li><b>Collect & convert.</b> Duplicates become tavern coins (10/30/100/300); 100 coins = free Player pack.</li>
          <li><b>Team & market.</b> AI grades your five S/A/B/C. Market trades are exact-price, no fee, no admin withdrawal anywhere.</li>
        </ol>
        <p className="muted">Honest limits: StudioNet testnet only; test GEN, cards and coins have no monetary value, no prizes, no cash-out. Rarity is deterministic pseudo-random from commit–reveal, not casino-grade RNG. Cards are contract records, not transferable NFTs. Contract: <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">{short(CONTRACT)} ↗</a></p>
        <button onClick={()=>{setTourStep(0);setTourOpen(true)}}>Replay the 30-second tour</button>
      </section>}
    </div>

    <footer className="footer">
      <span>Built by Bandit · </span>
      <a href="https://github.com/Beny25/tavern-fc" target="_blank" rel="noreferrer">GitHub</a><span> · </span>
      <a href="https://x.com/alidepok1" target="_blank" rel="noreferrer">X (Twitter)</a><span> · </span>
      <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">Contract</a>
      <div className="muted">StudioNet testnet only — test GEN has no real monetary value.</div>
    </footer>

    <nav className="bottomNav">
      {([['packs','🎴','Packs'],['album','📒','Album'],['team','⚽','Team'],['market','🏪','Market'],['how','🍻','How']] as const).map(([k,icon,label])=>
        <button key={k} className={tab===k?'active':''} onClick={()=>goTab(k)}><span>{icon}</span>{label}</button>)}
    </nav>

    {notice&&<div className={`notice ${notice.kind==='err'?'err':''}`}><span>{notice.text}</span>
      {notice.hash&&<a href={`${EXPLORER}/tx/${notice.hash}`} target="_blank" rel="noreferrer">View tx ↗</a>}
      <button onClick={()=>setNotice(null)}>✕</button></div>}

    {revealShow&&revealed.length>0&&<RevealShow cards={revealed} onClose={()=>setRevealShow(false)} onAlbum={()=>{setRevealShow(false);goTab('album')}}/>}
    {tourOpen&&<div className="tourOverlay"><div className="tourCard">
      <h2>{tour[tourStep].t}</h2><p>{tour[tourStep].b}</p>
      <div className="tourDots">{tour.map((_,i)=><span key={i} className={i===tourStep?'on':''}/>)}</div>
      <label className="checkRow"><input type="checkbox" checked={dontShow} onChange={e=>setDontShow(e.target.checked)}/> Don't show again</label>
      <div className="rowBetween">
        <button className="ghost" onClick={closeTour}>Skip</button>
        <span className="rowWrap">
          {tourStep>0&&<button onClick={()=>setTourStep(tourStep-1)}>Back</button>}
          {tourStep<tour.length-1?<button className="primary" onClick={()=>setTourStep(tourStep+1)}>Next</button>
            :<button className="primary" onClick={closeTour}>🎴 Open a pack</button>}
        </span>
      </div>
    </div></div>}
  </div>
}
