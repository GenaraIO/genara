import { CreateProjectInput } from "@core/schemas/project";

export type FormErrors = Partial<Record<keyof CreateProjectInput, string>>;
