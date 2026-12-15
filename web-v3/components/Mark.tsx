type MarkProps = { size?: number; className?: string };

export function Mark({ size = 28, className }: MarkProps) {
  return (
    <img
      className={className ?? 'moth-mark'}
      src="/folder-plus-icon-dark-animated.gif"
      width={size}
      height={size}
      alt=""
      draggable={false}
    />
  );
}
