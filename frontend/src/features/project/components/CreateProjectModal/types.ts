import { CreateProjectInput } from "@src/schemas/project";

export type FormErrors = Partial<Record<keyof CreateProjectInput, string>>;
