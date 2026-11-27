/**
 * Uma só tabela de cores para estados em todo o TCRH.
 * verde = concluído/aprovado · turquesa = em curso · laranja = atenção/pendente
 * vermelho = problema/rejeitado · azul = informação · cinzento = neutro
 */
export type StatusTone = "success" | "active" | "warning" | "danger" | "info" | "neutral";

const MAPA: Record<string, StatusTone> = {
  // concluído / aprovado
  approved: "success", aprovado: "success", aprovada: "success", paid: "success", pago: "success", paga: "success",
  completed: "success", concluido: "success", concluída: "success", finalizou: "success",
  day_finished: "success", active: "success", ativo: "success", ativa: "success", importado: "success", ok: "success",
  // em curso
  working: "active", trabalhando: "active", em_andamento: "active", in_progress: "active", a_trabalhar: "active",
  // atenção
  pending: "warning", pendente: "warning", lunch_break: "warning", almoco: "warning", almoço: "warning",
  waiting: "warning", aguardando: "warning", partial: "warning", parcial: "warning", em_falta: "warning",
  // problema
  rejected: "danger", rejeitado: "danger", rejeitada: "danger", denied: "danger", negado: "danger",
  cancelled: "danger", cancelado: "danger", cancelada: "danger", expired: "danger", expirado: "danger",
  not_working: "danger", falta: "danger", erro: "danger", error: "danger", overdue: "danger", vencido: "danger",
  // informação
  scheduled: "info", agendado: "info", vacation: "info", ferias: "info", férias: "info", holiday: "info", feriado: "info",
  // neutro
  inactive: "neutral", inativo: "neutral", inativa: "neutral", draft: "neutral", rascunho: "neutral",
};

export function statusTone(status?: string | null): StatusTone {
  if (!status) return "neutral";
  const k = status.toString().trim().toLowerCase().replace(/\s+/g, "_");
  return MAPA[k] ?? "neutral";
}

/** Classes para quem não usa <Badge> (chips, cartões). */
export const TONE_CLASSES: Record<StatusTone, string> = {
  success: "bg-success/15 text-success-ink border-success/30",
  active: "bg-accent/15 text-teal-ink border-accent/30",
  warning: "bg-warning/15 text-warning-ink border-warning/30",
  danger: "bg-destructive/12 text-danger-ink border-destructive/30",
  info: "bg-secondary/12 text-secondary border-secondary/30",
  neutral: "bg-muted text-muted-foreground border-border",
};
