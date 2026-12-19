import { useEffect, useRef } from "react";

export default function EvidenceImage({ image, alt, className }: { image: Blob; alt: string; className: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const url = URL.createObjectURL(image);
    element.src = url;
    return () => {
      element.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [image]);
  return <img ref={ref} alt={alt} className={className} />;
}
