import { useEffect, useState } from 'react'
import { NavLink, Link } from 'react-router-dom'
import { CalendarDays, BookOpen, BookOpenText, NotebookPen, FilePenLine, Mic, Brain, Network, Image, List, Plus, Settings, ChevronDown, X, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
export default function AppSidebar({ mobileOpen, onClose, collapsed, onCollapse }: { mobileOpen:boolean;onClose:()=>void;collapsed:boolean;onCollapse:()=>void }) {
 useEffect(()=>{if(!mobileOpen)return;const key=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose()};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[mobileOpen,onClose])
 const [speaking,setSpeaking]=useState(true)
 const [vocab,setVocab]=useState(true)
 const item=(to:string,label:string,Icon:typeof BookOpen,end=false,compact=false)=><NavLink key={to} end={end} to={to} title={label} aria-label={label} onClick={onClose} className={({isActive})=>'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition '+(compact?'lg:justify-center lg:px-0 ':'')+(isActive?'bg-emerald-700 text-white':'text-slate-300 hover:bg-white/5 hover:text-white')}><Icon size={15} className="shrink-0"/><span className={'min-w-0 leading-5 '+(compact?'lg:hidden':'')}>{label}</span></NavLink>
 return <>{mobileOpen&&<button type="button" aria-label="Đóng menu" onClick={onClose} className="fixed inset-0 z-40 bg-black/40 lg:hidden"/>}<aside id="app-sidebar" data-app-sidebar className={'fixed inset-y-0 left-0 z-50 flex w-60 max-w-[85vw] flex-col border-r border-white/5 bg-[#202624] text-white transition-transform lg:z-30 '+(collapsed?'lg:w-16 ':'')+'lg:translate-x-0 '+(mobileOpen?'translate-x-0':'-translate-x-full invisible lg:visible')}>
 <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-3"><Link to="/folders" onClick={onClose} className={'flex items-center gap-2 text-sm font-bold '+(collapsed?'lg:hidden':'')}><span className="rounded-lg bg-emerald-600 p-1.5"><BookOpen size={19}/></span>Vocab Library</Link><button type="button" aria-label={collapsed?'Mở rộng sidebar':'Thu gọn sidebar'} title={collapsed?'Mở rộng sidebar':'Thu gọn sidebar'} aria-controls="app-sidebar" aria-expanded={!collapsed} className="hidden size-8 shrink-0 items-center justify-center rounded-lg hover:bg-white/10 lg:flex" onClick={onCollapse}>{collapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}</button><button type="button" aria-label="Đóng menu" className="flex size-10 items-center justify-center rounded-lg lg:hidden" onClick={onClose}><X size={18}/></button></div>
 <nav aria-label="Điều hướng chính" className={'flex-1 space-y-5 overflow-y-auto px-3 py-5 '+(collapsed?'lg:hidden':'')}><section><button type="button" aria-expanded={speaking} aria-controls="sidebar-speaking" onClick={()=>setSpeaking(value=>!value)} className="flex w-full items-center gap-2.5 px-3 py-2 text-sm font-semibold text-emerald-300"><Mic size={17}/>Speaking<ChevronDown size={14} className={'ml-auto transition '+(speaking?'':'-rotate-90')}/></button>{speaking&&<div id="sidebar-speaking" className="ml-5 mt-1 space-y-1 border-l border-white/15 pl-2 [&_a]:gap-2 [&_a]:px-2 [&_a]:text-xs">{item('/speaking','Danh sách bài shadowing',List,true)}</div>}</section>
 <section><div className="flex items-center gap-1"><button type="button" aria-expanded={vocab} aria-controls="sidebar-vocab" onClick={()=>setVocab(value=>!value)} className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-sm font-semibold text-emerald-300"><BookOpen size={17}/>Vocab<ChevronDown size={14} className={'ml-auto transition '+(vocab?'':'-rotate-90')}/></button></div>{vocab&&<div id="sidebar-vocab" className="ml-5 mt-1 space-y-1 border-l border-white/15 pl-2 [&_a]:gap-2 [&_a]:px-2 [&_a]:text-xs">{item('/folders','Bộ thẻ',BookOpen)}{item('/review','Ôn tập',Brain)}{item('/cards','Quản lý thẻ',List)}{item('/vocab/mind-map','Sơ đồ tư duy',Network)}{item('/vocab/images','Học từ qua ảnh',Image)}{item('/irregular-verbs','Động từ bất quy tắc',BookOpenText)}<Link to="/folders?add=1" onClick={onClose} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-300 hover:bg-white/5 hover:text-white"><Plus size={15}/>Thêm từ vựng</Link></div>}</section>
 <section>{item('/reading','Reading',BookOpenText)}</section><section>{item('/writing','Writing',FilePenLine)}</section><section>{item('/grammar','Grammar',NotebookPen)}</section><section>{item('/calendar','Calendar',CalendarDays)}</section></nav>
 {collapsed&&<nav aria-label="Điều hướng thu gọn" className="hidden min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 py-4 lg:flex">
  {item('/speaking','Speaking',Mic,false,true)}
  {item('/folders','Bộ thẻ',BookOpen,false,true)}
  {item('/review','Ôn tập',Brain,false,true)}
  {item('/cards','Quản lý thẻ',List,false,true)}
  {item('/vocab/mind-map','Sơ đồ tư duy',Network,false,true)}
  {item('/vocab/images','Học từ qua ảnh',Image,false,true)}
  {item('/irregular-verbs','Động từ bất quy tắc',BookOpenText,false,true)}
  <Link to="/folders?add=1" onClick={onClose} title="Thêm từ vựng" aria-label="Thêm từ vựng" className="flex items-center justify-center rounded-lg py-2.5 text-slate-300 hover:bg-white/5 hover:text-white"><Plus size={15}/></Link>
  {item('/reading','Reading',BookOpenText,false,true)}
  {item('/writing','Writing',FilePenLine,false,true)}
  {item('/grammar','Grammar',NotebookPen,false,true)}
  {item('/calendar','Calendar',CalendarDays,false,true)}
 </nav>}
 <div className="shrink-0 border-t border-white/10 p-3">{item('/settings','Cài đặt',Settings,false,collapsed)}</div>
 </aside></>
}
