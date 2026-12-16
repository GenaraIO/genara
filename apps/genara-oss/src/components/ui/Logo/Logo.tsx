import type { CSSProperties } from "react";
import styles from "./Logo.module.scss";

const ASPECT = 824 / 951;
const VIEWBOX_HEIGHT = 951;
const ARTWORK_STROKE = 12.5;

// Below ~68px the artwork's stroke drops under one device pixel and greys out; keep ~0.9px.
function strokeWidth(size: number) {
  return Math.max(ARTWORK_STROKE, (VIEWBOX_HEIGHT / size) * 0.9);
}

export interface LogoProps {
  /** Rendered height in px; the width follows the mark's aspect ratio. */
  size?: number;
  className?: string;
  title?: string;
}

export default function Logo({ size = 40, className = "", title }: LogoProps) {
  return (
    <svg
      width={Math.round(size * ASPECT)}
      height={size}
      viewBox="0 0 824 951"
      role={title ? "img" : "presentation"}
      aria-hidden={title ? undefined : true}
      className={`${styles.logo} ${className}`}
      style={{ "--logo-stroke": strokeWidth(size) } as CSSProperties}
      fillRule="evenodd"
      clipRule="evenodd"
      strokeLinecap="round"
      strokeMiterlimit={1}>
      {title && <title>{title}</title>}
      <g transform="translate(-489.177219,-563.833002)">
        <g transform="translate(0.189713,-3118.680836)">
          <g transform="matrix(1.203576,0,0,1.32819,42.856977,-781.493051)">
            <path
              className={styles.body}
              d="M691.988,3371.753C704.74,3365.081 720.451,3365.081 733.204,3371.753C794.136,3403.631 972.981,3497.2 1033.913,3529.078C1046.665,3535.75 1054.521,3548.08 1054.521,3561.423C1054.521,3625.18 1054.521,3812.317 1054.521,3876.074C1054.521,3889.418 1046.665,3901.748 1033.913,3908.419C972.981,3940.298 794.136,4033.867 733.204,4065.745C720.451,4072.417 704.74,4072.417 691.988,4065.745C631.056,4033.867 452.211,3940.298 391.279,3908.419C378.526,3901.748 370.671,3889.418 370.671,3876.074L370.671,3561.423C370.671,3548.08 378.526,3535.75 391.279,3529.078C452.211,3497.2 631.056,3403.631 691.988,3371.753Z"
            />
          </g>
          <g transform="translate(-0.189713,-0.109531)" className={styles.net}>
            <path d="M975.131,4287.402L1050.141,4244.094L1050.141,4157.48" />
            <path d="M675.091,4114.173L600.081,4157.48" />
            <path d="M750.101,4244.094L675.091,4287.402" />
            <path d="M825.111,4374.016L750.101,4417.323" />
            <path d="M900.121,4417.323L900.121,4503.937" />
            <path d="M975.131,4374.016L1050.141,4417.323" />
            <path d="M1050.141,4244.094L1125.151,4287.402" />
            <path d="M1125.151,4114.173L1200.161,4157.48" />
            <path d="M900.121,3897.638L975.131,3854.331L1050.141,3897.638L1050.141,3984.252L975.131,4027.559L900.121,3984.252L900.121,3897.638" />
            <path d="M975.131,4027.559L975.131,4114.173L1050.141,4157.48L1125.151,4114.173L1125.151,4027.559L1050.141,3984.252" />
            <path d="M900.121,3984.252L825.111,4027.559L825.111,4114.173L900.121,4157.48L975.131,4114.173" />
            <path d="M750.101,4244.094L750.101,4157.48L825.111,4114.173L900.121,4157.48L900.121,4244.094L825.111,4287.402L750.101,4244.094Z" />
            <path
              className={styles.cell}
              d="M750.101,3984.252L675.091,4027.559L675.091,4114.173L750.101,4157.48L825.111,4114.173L825.111,4027.559L750.101,3984.252Z"
            />
            <path
              className={styles.cell}
              transform="translate(150.020149,259.84252)"
              d="M750.101,3984.252L675.091,4027.559L675.091,4114.173L750.101,4157.48L825.111,4114.173L825.111,4027.559L750.101,3984.252Z"
            />
          </g>
        </g>
      </g>
    </svg>
  );
}
