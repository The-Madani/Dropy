import { engine } from '../services/engine';
import { isNative } from '../services/runtime';
import { openWebLink, webLink } from '../services/links';

export function MessageText({ text }: { text: string }) {
  return (
    <p dir="auto">
      {text.split(/(https?:\/\/[^\s<>]+)/gi).map((part, index) => {
        const candidate = part.replace(/[.,!?;،؛؟)\]}]+$/, '');
        const url = webLink(candidate);
        return url ? (
          <span key={index}>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              dir="ltr"
              onClick={(event) => {
                if (isNative()) {
                  event.preventDefault();
                  void openWebLink(url).catch(engine.reportError);
                }
              }}
            >
              {candidate}
            </a>
            {part.slice(candidate.length)}
          </span>
        ) : (
          part
        );
      })}
    </p>
  );
}
