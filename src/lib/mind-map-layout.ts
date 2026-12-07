type LayoutNode = {
  id: string
  position: { x: number; y: number }
  measured?: { width?: number; height?: number }
  data?: { title?: string; description?: string }
}
type LayoutEdge = { source: string; target: string }

const minRowGap = 18
const maxRowGap = 84

export function spreadMindMap<T extends LayoutNode>(nodes: T[], edges: LayoutEdge[], rootId: string, viewportHeight = 0): T[] {
  if (nodes.length < 2) return nodes
  const nodeIds = new Set(nodes.map(node => node.id))
  const outgoing = new Map<string, string[]>()
  const incoming = new Set<string>()
  for (const { source, target } of edges) {
    if (!nodeIds.has(source) || !nodeIds.has(target)) continue
    const children = outgoing.get(source)
    if (children) children.push(target)
    else outgoing.set(source, [target])
    incoming.add(target)
  }

  const root = nodeIds.has(rootId) ? rootId : nodes.find(node => !incoming.has(node.id))?.id ?? nodes[0].id
  const tree = new Map<string, string[]>()
  const order = [root]
  const visited = new Set(order)
  let cursor = 0
  for (const entry of [root, ...nodes.filter(node => !incoming.has(node.id)).map(node => node.id), ...nodeIds]) {
    if (!visited.has(entry)) {
      const branches = tree.get(root) ?? []
      branches.push(entry)
      tree.set(root, branches)
      visited.add(entry)
      order.push(entry)
    }
    // The first parent places a node that is linked from several branches.
    for (; cursor < order.length; cursor++) {
      const id = order[cursor]
      for (const child of outgoing.get(id) ?? []) {
        if (visited.has(child)) continue
        const children = tree.get(id) ?? []
        children.push(child)
        tree.set(id, children)
        visited.add(child)
        order.push(child)
      }
    }
  }

  const byId = new Map(nodes.map(node => [node.id, node]))
  const columnWidth = nodes.reduce((width, node) => Math.max(width, node.measured?.width ?? 208), 208) + 40
  const heights = new Map<string, number>()
  const reverseOrder = order.slice().reverse()
  for (const id of reverseOrder) {
    const node = byId.get(id)!
    const titleLines = Math.max(1, Math.ceil((node.data?.title?.length ?? 0) / 19))
    const descriptionLines = node.data?.description ? Math.min(4, Math.ceil(node.data.description.length / 23)) : 0
    const height = node.measured?.height ?? (30 + titleLines * 24 + (descriptionLines ? 4 + descriptionLines * 16 : 0))
    heights.set(id, height)
  }
  function measure(gap: number) {
    const sizes = new Map<string, number>()
    const blockHeight = (ids: string[]) =>
      ids.reduce((height, id) => height + sizes.get(id)!, 0) + Math.max(0, ids.length - 1) * gap
    for (const id of reverseOrder) sizes.set(id, Math.max(heights.get(id)!, blockHeight(tree.get(id) ?? [])))
    return { sizes, blockHeight, gap }
  }
  const compact = measure(minRowGap)

  const left: string[] = []
  const right: string[] = []
  for (const id of tree.get(root) ?? []) {
    const side = compact.blockHeight(right) <= compact.blockHeight(left) ? right : left
    side.push(id)
  }

  function fitRows(ids: string[]) {
    const available = viewportHeight - 96
    if (compact.blockHeight(ids) >= available) return compact
    let best = compact
    let upper = maxRowGap
    while (upper - best.gap > 1) {
      const candidate = measure((upper + best.gap) / 2)
      if (candidate.blockHeight(ids) <= available) best = candidate
      else upper = candidate.gap
    }
    return best
  }

  const positions = new Map([[root, { x: 0, y: 0 }]])
  const rows: { id: string; x: number; y: number; spacing: ReturnType<typeof measure> }[] = []
  function queue(ids: string[], x: number, centerY: number, spacing: ReturnType<typeof measure>) {
    let top = centerY - spacing.blockHeight(ids) / 2
    for (const id of ids) {
      const size = spacing.sizes.get(id)!
      rows.push({ id, x, y: top + size / 2, spacing })
      top += size + spacing.gap
    }
  }
  queue(left, -columnWidth, 0, fitRows(left))
  queue(right, columnWidth, 0, fitRows(right))
  for (const { id, x, y, spacing } of rows) {
    positions.set(id, { x, y })
    queue(tree.get(id) ?? [], x + Math.sign(x) * columnWidth, y, spacing)
  }
  return nodes.map(node => ({ ...node, position: positions.get(node.id)! }))
}
