export default function Badge({ tool, size = 44 }) {
  return (
    <span className="badge" style={{ '--c': tool.color, width: size, height: size, fontSize: size * 0.28 }} aria-hidden="true">
      {tool.badge}
    </span>
  )
}
