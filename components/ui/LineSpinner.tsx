/**
 * LINE's recommended LINE MINI App loading icon (light-mode variant), copied from
 * https://developers.line.biz/en/docs/line-mini-app/design/loading-icon.
 * LINE asks for it at 30×30, centered on the screen.
 */
export function LineSpinner({ label = "Loading" }: { label?: string }) {
    return (
        <svg
            role="status"
            aria-label={label}
            xmlns="http://www.w3.org/2000/svg"
            width="30"
            height="30"
            viewBox="0 0 30 30"
        >
            <circle
                cx="15"
                cy="15"
                r="13"
                fill="none"
                stroke="#b7b7b7"
                strokeWidth="2"
                strokeLinecap="round"
                transform="rotate(216.567 15 15)"
            >
                <animateTransform
                    attributeName="transform"
                    type="rotate"
                    calcMode="linear"
                    values="0 15 15;320 15 15;720 15 15"
                    keyTimes="0;0.5;1"
                    dur="1s"
                    begin="0s"
                    repeatCount="indefinite"
                />
                <animate
                    attributeName="stroke-dasharray"
                    calcMode="linear"
                    values="0 80; 70 80; 00 80"
                    keyTimes="0;0.5;1"
                    dur="1s"
                    begin="0s"
                    repeatCount="indefinite"
                />
            </circle>
        </svg>
    );
}
