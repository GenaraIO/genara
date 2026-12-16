import type { ReactNode } from "react";
import ServiceListEmpty from "./ServiceListEmpty";
import ServiceListToolbar from "./ServiceListToolbar";
import ServiceTable from "./ServiceTable";
import styles from "./ServiceList.module.scss";

// The root is the size container: toolbar and rows switch between table, tablet and phone by its width.
const ServiceListRoot = ({ children }: { children: ReactNode }) => <div className={styles.wrapper}>{children}</div>;

const ServiceList = Object.assign(ServiceListRoot, {
  Toolbar: ServiceListToolbar,
  Table: ServiceTable,
  Empty: ServiceListEmpty,
});

export default ServiceList;
