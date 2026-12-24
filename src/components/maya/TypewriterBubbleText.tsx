import React, { useEffect, useState } from 'react';

interface TypewriterBubbleTextProps {
  text: string;
  instant: boolean;
}

export default function TypewriterBubbleText({ text, instant }: TypewriterBubbleTextProps) {
  const [displayed, setDisplayed] = useState<string>(instant ? text : '');

  useEffect(() => {
    if (instant) {
      setDisplayed(text);
      return;
    }
    const chars = Array.from(text);
    let idx = 0;
    setDisplayed('');
    const timer = setInterval(() => {
      idx += 1;
      setDisplayed(chars.slice(0, idx).join(''));
      if (idx >= chars.length) {
        clearInterval(timer);
      }
    }, 24);
    return () => clearInterval(timer);
  }, [text, instant]);

  const isTyping = !instant && displayed.length < text.length;

  return (
    <span className="text-[10px] leading-[1.2] font-bold tracking-[0.01em] text-white group-hover/bubble:text-amber-300 transition-colors line-clamp-2">
      {displayed}
      {isTyping && (
        <span
          className="inline-block w-[2px] h-2.5 ml-0.5 bg-amber-300 align-middle animate-pulse"
          aria-hidden="true"
        />
      )}
    </span>
  );
}
