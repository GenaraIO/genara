import { ReactNode } from "react";
import styles from "./SettingsCard.module.scss";

interface HeaderProps {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}

const Header = ({ title, subtitle, actions }: HeaderProps) => (
  <>
    <div className={styles.cardHeader}>
      <div className={styles.cardHeaderText}>
        <h2 className={styles.title}>{title}</h2>
        {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
      </div>
      {actions}
    </div>
    <div className={styles.divider} />
  </>
);

const Divider = () => <div className={styles.divider} />;

const Form = ({ children }: { children: ReactNode }) => (
  <div className={styles.form}>{children}</div>
);

const FormRow = ({ children }: { children: ReactNode }) => (
  <div className={styles.formRow}>{children}</div>
);

interface FooterProps {
  note?: string;
  children: ReactNode;
}

const Footer = ({ note, children }: FooterProps) => (
  <div className={styles.cardFooter}>
    {note ? <span className={styles.footerNote}>{note}</span> : <span />}
    {children}
  </div>
);

const Card = ({ children }: { children: ReactNode }) => (
  <div className={styles.card}>{children}</div>
);

const SettingsCard = Object.assign(Card, { Header, Divider, Form, FormRow, Footer });
export default SettingsCard;
