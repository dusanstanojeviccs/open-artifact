import { useState } from "react";

const models = [
  ["chatgpt", "ChatGPT"],
  ["deepseek", "DeepSeek"],
  ["kimi", "Kimi"],
  ["qwen", "Qwen"],
  ["grok", "Grok"],
  ["claude", "Claude"],
  ["gemini", "Gemini"],
];

export default function ClientLogos() {
  const [paused, setPaused] = useState(false);
  return (
    <section className="model-section" aria-label="Models">
      <div className="model-viewport">
        <div className={`model-track${paused ? " is-paused" : ""}`}>
          {[false, true].map((duplicate) => (
            <ul
              className="model-logos"
              key={String(duplicate)}
              aria-hidden={duplicate || undefined}
            >
              {models.map(([id, name]) => (
                <li key={id}>
                  <img
                    src={`/clients/${id}.svg`}
                    width="32"
                    height="32"
                    alt=""
                  />
                  <span>{name}</span>
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
      <button
        className="model-motion"
        onClick={() => setPaused(!paused)}
        aria-label={paused ? "Resume model carousel" : "Pause model carousel"}
        title={paused ? "Resume animation" : "Pause animation"}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="currentColor"
          aria-hidden="true"
        >
          {paused ? (
            <path d="m4 2 6 4-6 4Z" />
          ) : (
            <path d="M3 2h2v8H3zm4 0h2v8H7z" />
          )}
        </svg>
      </button>
    </section>
  );
}
