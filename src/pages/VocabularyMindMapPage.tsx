import {
  addEdge, applyEdgeChanges, applyNodeChanges, Background, ConnectionMode, Controls, Handle, MarkerType, NodeToolbar, Position,
  ReactFlow, ReactFlowProvider, useNodeConnections, useReactFlow, useStore, type Edge, type Node, type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, ArrowLeftRight, ArrowUpRight, ChevronDown, ChevronRight, Eye, EyeOff, Link2, Network, Pencil, Plus, Trash2 } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useAuth } from '../lib/AuthProvider'
import { managedNotes, noteMeaning } from '../lib/card-manager'
import { db } from '../lib/db'
import { folderPath } from '../lib/folders'
import LinkedCardDialog from '../lib/LinkedCardDialog'
import { spreadMindMap } from '../lib/mind-map-layout'
import { noteWord } from '../lib/related-words'
import VocabularyFolderSelect from '../lib/VocabularyFolderSelect'

const contentSchema = z.object({
  title: z.string(),
  description: z.string(),
  noteId: z.string().optional(),
})
const namedItem = z.object({ id: z.string(), name: z.string() })
const graphSchema = namedItem.extend({
  layout: z.enum(['compact', 'manual']).optional(),
  nodes: z.array(z.object({
    id: z.string(),
    position: z.object({ x: z.number(), y: z.number() }),
    data: contentSchema,
  })),
  edges: z.array(z.object({
    id: z.string(),
    source: z.string(),
    target: z.string(),
    sourceHandle: z.string().nullish(),
    targetHandle: z.string().nullish(),
  })),
})
const librarySchema = z.object({ maps: z.array(graphSchema) })
type Library = z.infer<typeof librarySchema>
type Graph = z.infer<typeof graphSchema>
type NodeContent = z.infer<typeof contentSchema>
type CanvasNode = Node<NodeContent, 'vocab'>
const deckRootId = 'deck-root'
const isGroupNode = (id: string) => id === deckRootId || id.startsWith('folder:') || id.startsWith('group:')
const readableFit = { minZoom: 0.8, maxZoom: 1, padding: 0.1 }

function visibleBranchNodes(nodes: CanvasNode[], edges: Edge[], collapsed: Set<string>) {
  const children = new Map<string, string[]>()
  const incoming = new Set<string>()
  for (const edge of edges) {
    incoming.add(edge.target)
    const targets = children.get(edge.source)
    if (targets) targets.push(edge.target)
    else children.set(edge.source, [edge.target])
  }
  const pending = nodes.filter(node => !incoming.has(node.id)).map(node => node.id)
  const visible = new Set<string>()
  while (pending.length) {
    const id = pending.pop()!
    if (visible.has(id)) continue
    visible.add(id)
    if (!collapsed.has(id)) for (const child of children.get(id) ?? []) pending.push(child)
  }
  return visible
}

function canLink(parent: string, child: string, edges: Edge[]) {
  if (parent === child) return false
  const descendants = new Set<string>()
  const pending = [child]
  while (pending.length) {
    const id = pending.pop()!
    if (id === parent) return false
    if (descendants.has(id)) continue
    descendants.add(id)
    for (const edge of edges) if (edge.source === id) pending.push(edge.target)
  }
  return true
}

function parentLink(source: string, target: string): Edge {
  return { id: JSON.stringify([source, target]), source, target }
}

function routeEdges(nodes: CanvasNode[], edges: Edge[], compact: boolean) {
  const byId = new Map(nodes.map(node => [node.id, node]))
  return edges.map(edge => {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    if (!source || !target) return edge

    const dx = target.position.x - source.position.x
    const dy = target.position.y - source.position.y
    const horizontalGap = Math.abs(dx) - ((source.measured?.width ?? 208) + (target.measured?.width ?? 208)) / 2
    const verticalGap = Math.abs(dy) - ((source.measured?.height ?? 60) + (target.measured?.height ?? 60)) / 2
    const [sourceHandle, targetHandle] = (compact && dx !== 0) || horizontalGap >= verticalGap
      ? (dx >= 0 ? ['right', 'left'] : ['left', 'right'])
      : (dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'])
    return edge.sourceHandle === sourceHandle && edge.targetHandle === targetHandle
      ? edge
      : { ...edge, sourceHandle, targetHandle }
  })
}

const emptyLibrary: Library = { maps: [] }

function readLibrary(owner: string): Library {
  try {
    const current = localStorage.getItem('vocab-mind-map-v2:' + owner)
    if (current) return librarySchema.parse(JSON.parse(current))
    const legacy = z.array(contentSchema.extend({ id: z.string(), parentId: z.string().nullable() }))
      .parse(JSON.parse(localStorage.getItem('vocab-mind-map-v1:' + owner) ?? '[]'))
    if (!legacy.length) return emptyLibrary

    const nodes: Graph['nodes'] = []
    const edges: Graph['edges'] = []
    const children = new Map<string | null, typeof legacy>()
    for (const node of legacy) {
      const siblings = children.get(node.parentId)
      if (siblings) siblings.push(node)
      else children.set(node.parentId, [node])
    }
    const pending = (children.get(null) ?? []).map(node => ({ node, depth: 0 }))
    const visited = new Set<string>()
    for (let index = 0; index < pending.length; index++) {
      const { node, depth } = pending[index]
      if (visited.has(node.id)) continue
      visited.add(node.id)
      const { id, parentId, ...data } = node
      nodes.push({ id, data, position: { x: depth * 270, y: index * 135 } })
      if (parentId) edges.push({ id: JSON.stringify([parentId, id]), source: parentId, target: id, sourceHandle: 'right', targetHandle: 'left' })
      for (const child of children.get(id) ?? []) pending.push({ node: child, depth: depth + 1 })
    }
    return { maps: [{ id: 'imported', name: legacy[0].title, nodes, edges }] }
  } catch {
    return emptyLibrary
  }
}

export default function VocabularyMindMapPage() {
  const { session } = useAuth()
  return session && <MindMapLibrary key={session.user.id} owner={session.user.id}/>
}

function MindMapPreview({ graph }: { graph: Graph }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context || !graph.nodes.length) return
    const width = 360
    const height = 154
    const scale = Math.min(window.devicePixelRatio || 1, 2)
    element.width = width * scale
    element.height = height * scale
    context.setTransform(scale, 0, 0, scale, 0, 0)
    const sample = graph.nodes.slice(0, 24)
    const sampleIds = new Set(sample.map(node => node.id))
    const edges = graph.edges.filter(edge => sampleIds.has(edge.source) && sampleIds.has(edge.target))
    const nodes = graph.layout === 'compact' ? spreadMindMap(sample, edges, deckRootId) : sample
    const xValues = nodes.map(node => node.position.x)
    const yValues = nodes.map(node => node.position.y)
    const left = Math.min(...xValues)
    const right = Math.max(...xValues)
    const top = Math.min(...yValues)
    const bottom = Math.max(...yValues)
    const zoom = Math.min((width - 88) / Math.max(1, right - left), (height - 44) / Math.max(1, bottom - top), 0.42)
    const points = new Map(nodes.map(node => [node.id, {
      x: width / 2 + (node.position.x - (left + right) / 2) * zoom,
      y: height / 2 + (node.position.y - (top + bottom) / 2) * zoom,
    }]))
    context.strokeStyle = '#64a896'
    context.lineWidth = 1.2
    for (const edge of edges) {
      const source = points.get(edge.source)!
      const target = points.get(edge.target)!
      const midX = (source.x + target.x) / 2
      context.beginPath()
      context.moveTo(source.x, source.y)
      context.bezierCurveTo(midX, source.y, midX, target.y, target.x, target.y)
      context.stroke()
    }
    for (const [id, point] of points) {
      const group = isGroupNode(id) || (nodes.length > 1 && !edges.some(edge => edge.target === id) &&
        edges.some(edge => edge.source === id))
      const boxWidth = group ? 42 : 28
      const boxHeight = group ? 14 : 10
      context.beginPath()
      context.roundRect(point.x - boxWidth / 2, point.y - boxHeight / 2, boxWidth, boxHeight, 4)
      context.fillStyle = group ? '#147a67' : '#ffffff'
      context.strokeStyle = group ? '#147a67' : '#9cc8ba'
      context.fill()
      context.stroke()
    }
  }, [graph])

  return <div aria-hidden="true" className="relative grid aspect-[2.45] w-full place-items-center overflow-hidden bg-[#e8f3ee] [background-image:radial-gradient(#b5d5c8_1px,transparent_1px)] [background-size:15px_15px]">
    {graph.nodes.length
      ? <canvas ref={canvas} className="absolute inset-0 block h-full w-full object-contain"/>
      : <span className="grid size-12 place-items-center rounded-2xl border border-emerald-100 bg-white text-emerald-700 shadow-sm"><Network size={21}/></span>}
  </div>
}

function MindMapLibrary({ owner }: { owner: string }) {
  const [library, setLibrary] = useState(() => readLibrary(owner))
  const latest = useRef(library)
  const [params, setParams] = useSearchParams()
  const [nameEditor, setNameEditor] = useState<{ id?: string; name: string } | null>(null)
  const [deleting, setDeleting] = useState<Graph | null>(null)
  const cancelDelete = useRef<HTMLButtonElement>(null)
  const [error, setError] = useState('')
  const mapId = params.get('map')
  const graph = library.maps.find(item => item.id === mapId)

  function persist(update: (current: Library) => Library) {
    const next = update(latest.current)
    latest.current = next
    setLibrary(next)
    try {
      localStorage.setItem('vocab-mind-map-v2:' + owner, JSON.stringify(next))
      setError('')
    } catch {
      setError('Không thể lưu vào trình duyệt. Thay đổi hiện chỉ có trong phiên này.')
    }
  }

  function saveName() {
    if (!nameEditor?.name.trim()) return
    const { id, name } = nameEditor
    const item = { id: id ?? crypto.randomUUID(), name: name.trim() }
    persist(current => ({
      maps: id ? current.maps.map(row => row.id === id ? { ...row, name: item.name } : row)
        : [...current.maps, { ...item, nodes: [], edges: [] }],
    }))
    setNameEditor(null)
    if (!id) setParams({ map: item.id })
  }

  function removeMap() {
    if (!deleting) return
    persist(current => ({ maps: current.maps.filter(row => row.id !== deleting.id) }))
    setDeleting(null)
  }

  return (
    <main className="workspace-page gap-3 px-4 py-5 sm:px-6">
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {graph ? <>
        <header className="space-y-2">
          <Link to="/vocab/mind-map" className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:underline">
            <ArrowLeft size={15}/> Danh sách sơ đồ
          </Link>
          <h1 className="break-words text-3xl font-bold">{graph.name}</h1>
        </header>
        <section className="panel flex min-h-0 flex-1 flex-col overflow-hidden" aria-label={graph.name}>
          <ReactFlowProvider key={graph.id}>
            <MindMapCanvas graph={graph} onSave={(nodes, edges, layout) => persist(current => ({
              maps: current.maps.map(item => item.id === graph.id ? { ...item, nodes, edges, layout } : item),
            }))}/>
          </ReactFlowProvider>
        </section>
      </> : <>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
          <h1 className="text-3xl font-bold">Sơ đồ tư duy</h1>
          <Button type="button" onClick={() => setNameEditor({ name: '' })}><Plus size={16}/> Sơ đồ mới</Button>
        </header>
        {mapId && <p role="status" className="text-sm text-slate-600">Sơ đồ này không còn trong danh sách.</p>}
        <section className="min-h-0 flex-1 overflow-auto px-1 pt-1 pb-4" aria-label="Danh sách sơ đồ">
          {library.maps.length ? <ul className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,15.5rem),1fr))]">
            {library.maps.map(item => <li key={item.id} className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-emerald-300 hover:shadow-md focus-within:border-emerald-400">
              <Link to={'/vocab/mind-map?' + new URLSearchParams({ map: item.id })}
                className="block flex-1 rounded-t-2xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600">
                <MindMapPreview graph={item}/>
                <div className="flex items-start justify-between gap-3 px-4 pt-3">
                  <span className="min-w-0 break-words text-base font-semibold text-slate-900 group-hover:text-emerald-900">{item.name}</span>
                  <ArrowUpRight size={17} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true"/>
                </div>
              </Link>
              <div className="flex items-center justify-between gap-2 px-4 pt-1 pb-2">
                <span className="text-xs font-medium tabular-nums text-slate-500">{item.nodes.length} nút</span>
                <div className="flex items-center gap-0.5">
                  <Button type="button" variant="ghost" size="icon-sm" className="text-slate-600" aria-label={'Đổi tên ' + item.name} title="Đổi tên"
                    onClick={() => setNameEditor({ id: item.id, name: item.name })}><Pencil size={15}/></Button>
                  <Button type="button" variant="ghost" size="icon-sm" className="text-slate-600 hover:bg-red-50 hover:text-red-700"
                    aria-label={'Xóa ' + item.name} title="Xóa" onClick={() => setDeleting(item)}><Trash2 size={15}/></Button>
                </div>
              </div>
            </li>)}
          </ul> : <div className="grid min-h-52 content-center justify-items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white/60 p-5 text-center text-slate-600">
            <Network size={30} className="text-emerald-700" aria-hidden="true"/>
            <p>Chưa có sơ đồ. Bấm “Sơ đồ mới” để bắt đầu.</p>
          </div>}
        </section>
      </>}
      {nameEditor && <Dialog open onOpenChange={open => { if (!open) setNameEditor(null) }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{nameEditor.id ? 'Đổi tên sơ đồ' : 'Tạo sơ đồ'}</DialogTitle></DialogHeader>
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); saveName() }}>
            <Input aria-label="Tên sơ đồ" autoFocus required maxLength={120} value={nameEditor.name}
              onChange={event => setNameEditor({ ...nameEditor, name: event.target.value })}/>
            <Button type="submit" disabled={!nameEditor.name.trim()}>{nameEditor.id ? 'Lưu' : 'Tạo sơ đồ'}</Button>
          </form>
        </DialogContent>
      </Dialog>}
      {deleting && <Dialog open onOpenChange={open => { if (!open) setDeleting(null) }}>
        <DialogContent initialFocus={cancelDelete} className="gap-5 p-5 sm:max-w-sm sm:p-6">
          <DialogHeader className="text-left">
            <span className="mb-2 grid size-11 place-items-center rounded-xl bg-red-50 text-red-700"><Trash2 size={20}/></span>
            <DialogTitle>Xóa sơ đồ?</DialogTitle>
            <DialogDescription className="break-words">Sơ đồ “{deleting.name}” cùng các nút và liên kết sẽ bị xóa vĩnh viễn.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" ref={cancelDelete} variant="outline" onClick={() => setDeleting(null)}>Hủy</Button>
            <Button type="button" variant="destructive" onClick={removeMap}>Xóa sơ đồ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
    </main>
  )
}

const handleClass = '!size-3.5 !border-2 !border-white !bg-emerald-600'
const handlePositions = [Position.Left, Position.Top, Position.Right, Position.Bottom]
const NodeActionsContext = createContext<{
  connectionNodeId: string | null
  connecting: boolean
  dropTargetId: string | null
  collapsed: Set<string>
  expandable: Set<string>
  visibleEdgeIds: Set<string>
  toggleBranch: (id: string) => void
  toggleConnection: (id: string) => void
  openCard: (id: string) => void
  editNode: (id: string) => void
  removeNode: (id: string) => void
} | null>(null)
const nodeTypes = {
  vocab: function VocabularyNode({ id, data, selected }: NodeProps<CanvasNode>) {
    const [hidden, setHidden] = useState(false)
    const actions = useContext(NodeActionsContext)
    const connections = useNodeConnections({ id })
    const choosingConnection = selected && actions?.connectionNodeId === id
    const occupiedHandles = new Set(connections.filter(connection => actions?.visibleEdgeIds.has(connection.edgeId)).map(connection =>
      connection.source === id ? connection.sourceHandle : connection.targetHandle))
    const visibilityLabel = hidden ? 'Hiện từ tiếng Anh' : 'Ẩn từ tiếng Anh'
    const group = isGroupNode(id)
    const branchCollapsed = actions?.collapsed.has(id) ?? false
    const branchLabel = branchCollapsed ? 'Hiện các cấp con' : 'Thu gọn các cấp con'
    const highlighted = selected || actions?.dropTargetId === id
    return <article className={'w-52 rounded-xl border px-4 py-3 shadow-sm ' +
      (group ? 'bg-emerald-50 ' : 'bg-white ') + (highlighted ? 'border-emerald-600 ring-2 ring-emerald-200' : 'border-slate-300')}>
      {handlePositions.map(position => {
        const visible = occupiedHandles.has(position) || choosingConnection || actions?.connecting
        return <Handle key={position} id={position} type="source" position={position}
          isConnectable={!!visible} className={handleClass + (visible ? '' : ' !pointer-events-none !opacity-0')}/>
      })}
      <NodeToolbar isVisible={selected} position={Position.Top} offset={8}
        className="nodrag nopan flex items-center gap-0.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white p-1 shadow-md"
        onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
        {!group && <Button type="button" variant="ghost" size="icon-sm" aria-label={visibilityLabel} title={visibilityLabel}
          onClick={() => setHidden(value => !value)}>
          {hidden ? <EyeOff size={16}/> : <Eye size={16}/>}
        </Button>}
        {data.noteId && <Button type="button" size="sm" variant="ghost" className="text-emerald-700"
          onClick={() => { if (data.noteId) actions?.openCard(data.noteId) }}>Xem thẻ</Button>}
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Tạo liên kết" title="Tạo liên kết"
          aria-pressed={choosingConnection} className={choosingConnection ? 'bg-emerald-50 text-emerald-700' : ''}
          onClick={() => actions?.toggleConnection(id)}><Link2 size={15}/></Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Sửa nút" title="Sửa nút"
          onClick={() => actions?.editNode(id)}><Pencil size={15}/></Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Xóa nút" title="Xóa nút"
          className="text-red-600" onClick={() => actions?.removeNode(id)}><Trash2 size={15}/></Button>
      </NodeToolbar>
      <div className="flex items-start justify-between gap-2">
        <strong className="min-w-0 break-words text-slate-900">{hidden ? '•••••' : data.title}</strong>
        {actions?.expandable.has(id) && <button type="button" className="nodrag nopan shrink-0 rounded p-1 text-emerald-800 hover:bg-emerald-100"
          aria-label={branchLabel} title={branchLabel} aria-expanded={!branchCollapsed}
          onClick={event => { event.stopPropagation(); actions.toggleBranch(id) }}
          onDoubleClick={event => event.stopPropagation()}>
          {branchCollapsed ? <ChevronRight size={15}/> : <ChevronDown size={15}/>}
        </button>}
      </div>
      {data.description && <p className="mt-1 line-clamp-4 text-xs break-words whitespace-pre-wrap text-slate-600">{data.description}</p>}
    </article>
  },
}

function MindMapCanvas({ graph, onSave }: {
  graph: Graph
  onSave: (nodes: Graph['nodes'], edges: Graph['edges'], layout: Graph['layout']) => void
}) {
  const [nodes, setNodes] = useState<CanvasNode[]>(() => graph.nodes.map(node => ({ ...node, type: 'vocab' })))
  const [edges, setEdges] = useState<Edge[]>(graph.edges)
  const liveNodes = useRef(nodes)
  const liveEdges = useRef(edges)
  const canvas = useRef<HTMLDivElement>(null)
  const { screenToFlowPosition, fitView } = useReactFlow<CanvasNode>()
  const viewportHeight = useStore(state => state.height)
  const [editor, setEditor] = useState<{ node?: CanvasNode; pickCard: boolean } | null>(null)
  const [openNoteId, setOpenNoteId] = useState<string | null>(null)
  const [connectionNodeId, setConnectionNodeId] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    const children = new Set(edges.map(edge => edge.target))
    return new Set(edges.filter(edge => edge.source !== deckRootId &&
      (children.has(edge.source) || isGroupNode(edge.source))).map(edge => edge.source))
  })
  const [compact, setCompact] = useState(() => graph.layout === 'compact')
  const compactRef = useRef(compact)
  const dragOrigin = useRef<CanvasNode['position'] | null>(null)
  const visible = collapsed.size > 0 ? visibleBranchNodes(nodes, edges, collapsed) : new Set(nodes.map(node => node.id))
  const visibleEdgeIds = new Set(edges.filter(edge =>
    visible.has(edge.source) && visible.has(edge.target) && !collapsed.has(edge.source)).map(edge => edge.id))
  const visibleEdges = edges.filter(edge => visibleEdgeIds.has(edge.id))
  const shownNodes = nodes.filter(node => visible.has(node.id))
  const positionedNodes = compact ? spreadMindMap(shownNodes, visibleEdges, deckRootId, viewportHeight) : shownNodes
  const displayPositions = new Map(positionedNodes.map(node => [node.id, node.position]))
  const displayNodes = nodes.map(node => {
    const position = displayPositions.get(node.id)
    return position ? { ...node, position } : { ...node, hidden: true, selected: false }
  })
  const expandable = new Set(edges.map(edge => edge.source))
  const selectedLinks = edges.filter(edge => edge.selected && visibleEdgeIds.has(edge.id))
  const reversible = selectedLinks[0]

  function save() {
    onSave(
      liveNodes.current.map(({ id, position, data }) => ({ id, position, data })),
      liveEdges.current.map(({ id, source, target, sourceHandle, targetHandle }) => ({ id, source, target, sourceHandle, targetHandle })),
      compactRef.current ? 'compact' : 'manual',
    )
  }

  function updateNodes(next: CanvasNode[]) {
    liveNodes.current = next
    setNodes(next)
  }

  function updateEdges(next: Edge[]) {
    liveEdges.current = next
    setEdges(next)
  }

  function setLayout(enabled: boolean) {
    compactRef.current = enabled
    setCompact(enabled)
  }

  function startManualLayout() {
    if (!compactRef.current) return
    updateNodes(liveNodes.current.map(node => ({ ...node, position: displayPositions.get(node.id) ?? node.position })))
    setLayout(false)
  }

  function findDropTarget(dragged: CanvasNode) {
    const candidates = liveNodes.current.filter(node =>
      visible.has(node.id) &&
      Math.abs(node.position.x - dragged.position.x) <= (node.measured?.width ?? 208) / 2 &&
      Math.abs(node.position.y - dragged.position.y) <= (node.measured?.height ?? 60) / 2 &&
      canLink(node.id, dragged.id, liveEdges.current))
    return candidates.sort((left, right) =>
      Math.hypot(left.position.x - dragged.position.x, left.position.y - dragged.position.y) -
      Math.hypot(right.position.x - dragged.position.x, right.position.y - dragged.position.y))[0]
  }

  function editNode(id: string) {
    const node = liveNodes.current.find(item => item.id === id)
    if (node) setEditor({ node, pickCard: false })
  }

  function saveNode(data: NodeContent) {
    if (editor?.node) {
      const id = editor.node.id
      updateNodes(liveNodes.current.map(node => node.id === id ? { ...node, data } : node))
    } else {
      const bounds = canvas.current?.getBoundingClientRect()
      const position = bounds ? screenToFlowPosition({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }) : { x: 0, y: 0 }
      while (liveNodes.current.some(node => Math.abs(node.position.x - position.x) < 210 && Math.abs(node.position.y - position.y) < 85)) {
        position.y += 95
        if (bounds && position.y > screenToFlowPosition({ x: bounds.left, y: bounds.bottom - 80 }).y) {
          position.x += 230
          position.y = screenToFlowPosition({ x: bounds.left, y: bounds.top + 40 }).y
        }
      }
      const id = crypto.randomUUID()
      updateNodes([...liveNodes.current.map(node => ({ ...node, selected: false })),
        { id, type: 'vocab', position, data, selected: true }])
    }
    save()
    setEditor(null)
  }

  return <>
    <div className="flex flex-wrap items-center gap-2 border-b p-2">
      <Button type="button" size="sm" onClick={() => setEditor({ pickCard: false })}><Plus size={15}/> Thêm nút</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => setEditor({ pickCard: true })}>Thêm từ bộ thẻ</Button>
      {reversible && <Button type="button" size="sm" variant="ghost" onClick={() => {
        if (!canLink(reversible.target, reversible.source, liveEdges.current.filter(edge => edge.id !== reversible.id))) return
        updateEdges(liveEdges.current.map(edge => edge.id === reversible.id ? {
          ...edge, source: edge.target, target: edge.source,
          sourceHandle: edge.targetHandle, targetHandle: edge.sourceHandle,
        } : edge))
        save()
      }}><ArrowLeftRight size={14}/> Đảo chiều cha → con</Button>}
      {selectedLinks.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => {
        const removed = new Set(selectedLinks.map(edge => edge.id))
        updateEdges(liveEdges.current.filter(edge => !removed.has(edge.id)))
        save()
      }}><Trash2 size={14}/> Xóa đường nối</Button>}
    </div>
    <p className="px-3 py-2 text-xs text-slate-600">Thả một thẻ lên nút khác để đặt nút đó làm cha, hoặc dùng điểm nối để vẽ dây.</p>
    <div ref={canvas} className="relative min-h-0 flex-1 bg-slate-50">
      <NodeActionsContext.Provider value={{
        connectionNodeId,
        connecting,
        dropTargetId,
        collapsed,
        expandable,
        visibleEdgeIds,
        toggleBranch: id => {
          setCollapsed(current => {
            const next = new Set(current)
            if (!next.delete(id)) next.add(id)
            return next
          })
          if (compactRef.current) void fitView({ ...readableFit, duration: 180 })
        },
        toggleConnection: id => setConnectionNodeId(current => current === id ? null : id),
        openCard: setOpenNoteId,
        editNode,
        removeNode: id => {
          updateNodes(liveNodes.current.filter(node => node.id !== id))
          updateEdges(liveEdges.current.filter(edge => edge.source !== id && edge.target !== id))
          save()
        },
      }}>
        <ReactFlow
          nodes={displayNodes}
          edges={routeEdges(displayNodes, edges, compact).map(edge => visibleEdgeIds.has(edge.id) ? edge : { ...edge, hidden: true, selected: false })}
          nodeTypes={nodeTypes}
          nodeOrigin={[0.5, 0.5]}
          fitView
          minZoom={0.12}
          fitViewOptions={readableFit}
          connectionMode={ConnectionMode.Loose}
          zoomOnDoubleClick={false}
          isValidConnection={({ source, target }) => canLink(source, target, liveEdges.current) && !liveEdges.current.some(edge =>
            (edge.source === source && edge.target === target) || (edge.source === target && edge.target === source))}
          deleteKeyCode={null}
          onNodesChange={changes => {
            const moved = changes.some(change => change.type === 'position' && change.position && !change.dragging)
            if (!dragOrigin.current && moved) startManualLayout()
            updateNodes(applyNodeChanges(changes, liveNodes.current))
            if (!dragOrigin.current && moved) save()
          }}
          onNodeDragStart={(_, node) => {
            dragOrigin.current = { ...node.position }
            startManualLayout()
          }}
          onNodeDrag={(_, node, draggedNodes) => setDropTargetId(draggedNodes.length === 1 ? findDropTarget(node)?.id ?? null : null)}
          onNodeDragStop={(_, node, draggedNodes) => {
            const target = draggedNodes.length === 1 ? findDropTarget(node) : undefined
            if (target && dragOrigin.current) {
              const position = dragOrigin.current
              updateNodes(liveNodes.current.map(item => item.id === node.id ? { ...item, position } : item))
              const previous = liveEdges.current.find(edge => edge.source === target.id && edge.target === node.id)
              updateEdges([...liveEdges.current.filter(edge => edge.target !== node.id), previous ?? parentLink(target.id, node.id)])
            }
            dragOrigin.current = null
            setDropTargetId(null)
            save()
          }}
          onEdgesChange={changes => updateEdges(applyEdgeChanges(changes, liveEdges.current))}
          onPaneClick={() => setConnectionNodeId(null)}
          onConnectStart={() => setConnecting(true)}
          onConnectEnd={() => {
            setConnecting(false)
            setConnectionNodeId(null)
          }}
          onConnect={connection => {
            updateEdges(addEdge(connection, liveEdges.current))
            save()
          }}
          onNodeDoubleClick={(_, node) => editNode(node.id)}
          defaultEdgeOptions={{ style: { stroke: '#059669', strokeWidth: 2 }, markerEnd: { type: MarkerType.ArrowClosed, color: '#059669' } }}
        >
          <Background gap={20} color="#cbd5e1"/>
          <Controls showInteractive={false}/>
        </ReactFlow>
      </NodeActionsContext.Provider>
    </div>
    {openNoteId && <LinkedCardDialog selectedNoteId={openNoteId} onClose={() => setOpenNoteId(null)}/>}
    {editor && <MindNodeDialog node={editor.node?.data} pickCard={editor.pickCard} title={editor.node ? 'Sửa nút' : 'Thêm nút'}
      onClose={() => setEditor(null)} onSave={saveNode}/>}
  </>
}

function MindNodeDialog({ node, title, pickCard, onClose, onSave }: {
  node?: NodeContent
  title: string
  pickCard: boolean
  onClose: () => void
  onSave: (content: NodeContent) => void
}) {
  const [content, setContent] = useState<NodeContent>(() => ({
    title: node?.title ?? '',
    description: node?.description ?? '',
    noteId: node?.noteId,
  }))
  const [picking, setPicking] = useState(pickCard)
  const [folderId, setFolderId] = useState('all')
  const [query, setQuery] = useState('')
  const folders = useLiveQuery(() => db.folders.orderBy('createdAt').toArray())
  const notes = useLiveQuery(() => db.notes.orderBy('createdAt').reverse().toArray())
  const loaded = !!folders && !!notes
  const matches = picking && loaded ? managedNotes(notes, folders, folderId, true, query) : []

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault()
          if (content.title.trim()) onSave({ ...content, title: content.title.trim(), description: content.description.trim() })
        }}>
          <Button type="button" variant="outline" aria-expanded={picking} onClick={() => setPicking(value => !value)}>
            {content.noteId ? 'Đổi thẻ từ vựng' : 'Chọn từ bộ thẻ'}
          </Button>
          {content.noteId && <Button type="button" variant="ghost" onClick={() => setContent({ ...content, noteId: undefined })}>
            Bỏ liên kết thẻ
          </Button>}
          {picking && <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <label htmlFor="mind-map-source">Bộ thẻ</label>
            <VocabularyFolderSelect id="mind-map-source" value={folderId} onChange={setFolderId}
              folders={folders ?? []} allowAll allowCreate={false} disabled={!loaded}/>
            <Input aria-label="Tìm từ vựng" placeholder="Tìm từ hoặc nghĩa…" value={query} onChange={event => setQuery(event.target.value)}/>
            {!loaded ? <p role="status" className="text-sm text-slate-500">Đang tải từ vựng…</p>
              : !matches.length ? <p className="text-sm text-slate-500">Không tìm thấy từ vựng.</p>
              : <ul aria-label="Kết quả từ vựng" className="max-h-44 overflow-y-auto overscroll-contain">
                {matches.slice(0, 50).map(note => {
                  const word = noteWord(note) || note.front
                  const meaning = noteMeaning(note)
                  const path = note.folderId ? folderPath(note.folderId, folders).map(folder => folder.name).join(' / ') : ''
                  return <li key={note.id}>
                    <button type="button" className="block w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-emerald-50"
                      onClick={() => { setContent({ title: word, description: meaning, noteId: note.id }); setPicking(false) }}>
                      <span className="block font-medium break-words">{word}</span>
                      <span className="block text-xs break-words text-slate-500">{[meaning, path].filter(Boolean).join(' · ')}</span>
                    </button>
                  </li>
                })}
              </ul>}
            {matches.length > 50 && <p className="text-xs text-slate-500">Hiện 50 trong {matches.length} kết quả. Nhập từ khóa để thu hẹp.</p>}
          </div>}
          <div>
            <label htmlFor="mind-node-title">Tên nút</label>
            <Input id="mind-node-title" required value={content.title} onChange={event => setContent({ ...content, title: event.target.value })}/>
          </div>
          <div>
            <label htmlFor="mind-node-description">Nghĩa hoặc ghi chú</label>
            <textarea id="mind-node-description" rows={3} className="w-full rounded-md border border-input bg-white px-3 py-2 text-sm"
              value={content.description} onChange={event => setContent({ ...content, description: event.target.value })}/>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Hủy</Button>
            <Button type="submit" disabled={!content.title.trim()}>Lưu nút</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
