import { ImageResponse } from 'next/og'

export const size = { width: 180, height: 180 }
export const contentType = 'image/png'

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0d3b2e' }}>
        <div
          style={{
            width: 92, height: 130, borderRadius: 14, background: '#f3ead7', border: '5px solid #c9a227',
            display: 'flex', alignItems: 'center', justifyContent: 'center', transform: 'rotate(-8deg)',
            color: '#c8102e', fontSize: 78,
          }}
        >
          ♥
        </div>
      </div>
    ),
    size,
  )
}
