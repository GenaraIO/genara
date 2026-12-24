"use client";

import { useState } from "react";
import { Globe, KeyRound, Lock, Pencil, Trash2 } from "lucide-react";
import { ContextMenu, EntityList, Textbox } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import type { ActorResponse } from "@core/schemas/connection";
import type { ProjectRef } from "@/utils/routes";
import { ElementConnections } from "@/features/connection";
import { useActors } from "../hooks";
import ActorModal from "./ActorModal";
import DeleteActorDialog from "./DeleteActorDialog";

const ICON = { public: Globe, authenticated: Lock, role: KeyRound } as const;

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  editing: ActorResponse | "new" | null;
  onEditingChange: (editing: ActorResponse | "new" | null) => void;
};

/** Who calls from outside: World and Signed in come with every project, every other actor is a token role. */
export default function ActorsTab({ projectId, projectRef, editing, onEditingChange }: Props) {
  const t = useT("connection");
  const tCommon = useT("common");
  const { data: actors = [], isLoading, isError } = useActors(projectId);
  const [deleting, setDeleting] = useState<ActorResponse | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const sorted = [...actors].sort((a, b) => Number(b.builtIn) - Number(a.builtIn) || a.name.localeCompare(b.name));

  const identity = (actor: ActorResponse) =>
    actor.identity.kind === "role" ? t("actors.identity.role", { role: actor.identity.role ?? actor.name }) : t(`actors.identity.${actor.identity.kind}`);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {editing && <ActorModal projectId={projectId} actor={editing === "new" ? undefined : editing} onClose={() => onEditingChange(null)} />}
      {deleting && <DeleteActorDialog projectId={projectId} actor={deleting} onClose={() => setDeleting(null)} />}
      <Textbox.Helper>{t("actors.intro")}</Textbox.Helper>
      {isLoading && <Textbox.Helper>{t("loading")}</Textbox.Helper>}
      {isError && <Textbox.Error>{errorText("ERR_CLIENT_ACTORS_LOAD_FAILED")}</Textbox.Error>}
      {sorted.length > 0 && (
        <EntityList>
          {sorted.map((actor) => {
            const Icon = ICON[actor.identity.kind];
            return (
              <div key={actor.id}>
                <EntityList.Row onClick={() => setOpen(open === actor.id ? null : actor.id)}>
                  <EntityList.Info>
                    <EntityList.Title>
                      <EntityList.Icon>
                        <Icon size={16} />
                      </EntityList.Icon>
                      <EntityList.Name>{actor.name}</EntityList.Name>
                      <EntityList.Badge>{identity(actor)}</EntityList.Badge>
                      {actor.builtIn && <EntityList.Badge>{t("actors.builtIn")}</EntityList.Badge>}
                    </EntityList.Title>
                    {actor.description && <EntityList.Description>{actor.description}</EntityList.Description>}
                  </EntityList.Info>
                  {!actor.builtIn && (
                    <EntityList.Actions>
                      <ContextMenu>
                        <ContextMenu.Trigger trigger="click" align="end">
                          <EntityList.MenuButton label={`${tCommon("options")} ${actor.name}`} />
                        </ContextMenu.Trigger>
                        <ContextMenu.Content>
                          <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => onEditingChange(actor)}>
                            {tCommon("action.edit")}
                          </ContextMenu.Item>
                          <ContextMenu.Separator />
                          <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => setDeleting(actor)}>
                            {tCommon("action.delete")}
                          </ContextMenu.DestructiveItem>
                        </ContextMenu.Content>
                      </ContextMenu>
                    </EntityList.Actions>
                  )}
                </EntityList.Row>
                {open === actor.id && (
                  <div style={{ padding: "8px 0 16px" }}>
                    <ElementConnections projectId={projectId} projectRef={projectRef} element={{ type: "actor", id: actor.id }} side="from" />
                  </div>
                )}
              </div>
            );
          })}
        </EntityList>
      )}
    </div>
  );
}
