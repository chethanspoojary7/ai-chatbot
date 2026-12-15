export function ChatbotMark({
  size = 22,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-[7px] ${className ?? ""}`}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden>
        <circle
          cx="16"
          cy="16"
          r="11"
          fill="none"
          stroke="white"
          strokeWidth="1.7"
          opacity="0.9"
        />
        <circle cx="16" cy="16" r="3.4" fill="white" />
        <circle
          cx="16"
          cy="16"
          r="6.4"
          fill="none"
          stroke="white"
          strokeWidth="1"
          opacity="0.35"
        />
      </svg>
    </span>
  );
}
