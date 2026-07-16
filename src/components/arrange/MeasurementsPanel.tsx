import { isFrameReady, useAppStore } from '../../state/store'
import { formatLength, formatSize } from '../../utils/units'

/**
 * Real-world hanging measurements, relative to the TOP-LEFT corner of the
 * selected wall area — what you need with a tape measure and a pencil.
 */
export function MeasurementsPanel() {
  const frames = useAppStore((s) => s.frames)
  const placements = useAppStore((s) => s.placements)
  const unit = useAppStore((s) => s.unit)

  const rows = frames.filter((f) => isFrameReady(f) && placements[f.id])
  if (rows.length === 0) return null

  return (
    <div className="measurements">
      <h3>Hanging measurements</h3>
      <p className="muted small">Distances from the top-left corner of your selected wall area.</p>
      <table>
        <thead>
          <tr>
            <th>Frame</th>
            <th>Size</th>
            <th>Center from left</th>
            <th>Center from top</th>
            <th>Top edge from top</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => {
            const p = placements[f.id]
            return (
              <tr key={f.id}>
                <td>{f.name}</td>
                <td>{formatSize(f.outerCm.w, f.outerCm.h, unit)}</td>
                <td>{formatLength(p.x, unit)}</td>
                <td>{formatLength(p.y, unit)}</td>
                <td>{formatLength(p.y - f.outerCm.h / 2, unit)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
