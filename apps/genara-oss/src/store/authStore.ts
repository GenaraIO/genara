import { create } from "zustand";

// Genara OSS has no accounts: one local person works in their own folder.
type AuthState = {
  userId: string;
  email: string;
  username: string;
  isAuthenticated: true;
};

export const useAuthStore = create<AuthState>()(() => ({
  userId: "local",
  email: "",
  username: "local",
  isAuthenticated: true,
}));
