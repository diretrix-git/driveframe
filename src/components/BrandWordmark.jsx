export default function BrandWordmark({ size = 22 }) {
  return (
    <span
      className="df-wordmark"
      style={{
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
        fontSize: size,
        fontWeight: 800,
        letterSpacing: "-0.04em",
        lineHeight: 1,
        display: "inline-flex",
        alignItems: "center",
        userSelect: "none",
      }}
    >
      <span>Drive</span>
      <span style={{ color: "#2563eb", fontWeight: 600 }}>Frame</span>
    </span>
  );
}
