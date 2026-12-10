import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { useOptimizedAuth } from '@/contexts/OptimizedAuthContext';
import { useUnifiedLocation } from '@/hooks/useUnifiedLocation';
import { supabase } from '@/integrations/supabase/client';
import { LogIn, LogOut, Coffee, Loader2, CheckCircle2, Timer, MapPin, Check } from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { TimeRegistration } from '@/types/timeRegistration';
import { AllowedLocation } from '@/types/index';
import { reverseGeocode } from '@/utils/geocoding';
import { calculateAdjustedTime } from '@/utils/calculateAdjustedTime';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AnnouncementNotification } from './AnnouncementNotification';
import { useWorkShiftValidation } from '@/hooks/useWorkShiftValidation';
import { loadOfflineCache, saveOfflineCache, isCacheFresh, ageInDays } from '@/utils/offlineCache';
import { enqueueRegistration, listQueue } from '@/utils/offlineQueue';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { Badge } from '@/components/ui/badge';
import { WifiOff, CloudUpload } from 'lucide-react';
import {
  getRegistrationErrorMessage,
  isRecoverableNetworkError,
  logRegistrationAttempt,
} from '@/utils/timeRegistrationReliability';
import { fetchAllowedLocationsForEmployee } from '@/utils/employeeAllowedLocations';
import { mergeTimeRecordLocations } from '@/utils/timeRecordLocations';
import type { GpsProblem } from '@/utils/unifiedLocationSystem';

const COOLDOWN_MS = 20 * 60 * 1000; // 20 minutos

/** Uma leitura dentro da obra feita há menos disto é reaproveitada ao tocar (evita nova espera do GPS). */
const LEITURA_RECENTE_MS = 60 * 1000;

const PROBLEMA_GPS_CURTO: Record<GpsProblem, string> = {
  permissao: 'Sem permissão de localização',
  desligado: 'Localização do telemóvel desligada',
  aproximada: 'Localização aproximada (não exata)',
};

const REQUEST_TIMEOUT_MS = 20000; // rede móvel em obra é lenta

const withTimeout = async <T,>(operation: PromiseLike<T>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error('Tempo limite de conexão excedido')), timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve(operation), timeout]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

/**
 * Executa a query cancelando-a de facto no timeout. Com `Promise.race` o request
 * seguia a correr: o servidor gravava, o cliente desistia e o ponto entrava duas vezes.
 */
const withAbortTimeout = async <T,>(
  run: (signal: AbortSignal) => PromiseLike<T>,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<T> => {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (timedOut) throw new Error('Tempo limite de conexão excedido');
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
};

/** Confirma no servidor se a batida já foi gravada, antes de enfileirar de novo. */
const serverHasAction = async (userId: string, date: string, action: string): Promise<boolean> => {
  try {
    const { data } = await withAbortTimeout(
      (signal) =>
        supabase
          .from('time_records')
          .select('*')
          .eq('user_id', userId)
          .eq('date', date)
          .in('status', ['active', 'approved'])
          .abortSignal(signal)
          .maybeSingle(),
      8000
    );
    return !!(data as any)?.[action];
  } catch {
    return false;
  }
};

// Helper para obter GPS diretamente caso o hook não tenha fornecido
const getCurrentGPS = (): Promise<{ latitude: number; longitude: number; accuracy?: number; timestamp: number } | null> => {
  if (!navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 8000);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp,
        });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 15000 }
    );
  });
};

// Determinar próxima ação baseado no registro do dia
const getNextActionFromRecord = (rec: any | null): 'clock_in' | 'lunch_start' | 'lunch_end' | 'clock_out' | null => {
  if (!rec || !rec.clock_in) return 'clock_in';
  if (!rec.lunch_start) return 'lunch_start';
  if (!rec.lunch_end) return 'lunch_end';
  if (!rec.clock_out) return 'clock_out';
  return null;
};

// Relógio isolado: só ele é redesenhado a cada segundo.
const LiveClock: React.FC = React.memo(() => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="mt-5 text-center">
      <div className="text-[44px] font-extrabold leading-none tracking-tight tabular-nums">{format(now, 'HH:mm:ss')}</div>
      <div className="mt-2 text-sm font-semibold text-white/60 first-letter:uppercase">{format(now, "EEEE, d 'de' MMMM", { locale: ptBR })}</div>
    </div>
  );
});
LiveClock.displayName = 'LiveClock';

const PASSOS: { key: 'clock_in' | 'lunch_start' | 'lunch_end' | 'clock_out'; label: string }[] = [
  { key: 'clock_in', label: 'Entrada' },
  { key: 'lunch_start', label: 'Almoço' },
  { key: 'lunch_end', label: 'Volta' },
  { key: 'clock_out', label: 'Saída' },
];

const minutos = (hhmm?: string | null) => {
  if (!hhmm) return null;
  const [h, m] = String(hhmm).split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
};

/** Horas trabalhadas hoje (só para mostrar): entrada → saída ou agora, menos o almoço. */
const horasHoje = (rec: any, agoraMin: number) => {
  const ent = minutos(rec?.clock_in);
  if (ent === null) return null;
  const sai = minutos(rec?.clock_out) ?? agoraMin;
  const iniA = minutos(rec?.lunch_start);
  const fimA = iniA !== null ? (minutos(rec?.lunch_end) ?? (rec?.clock_out ? iniA : agoraMin)) : null;
  const almoco = iniA !== null && fimA !== null ? Math.max(0, fimA - iniA) : 0;
  const total = Math.max(0, sai - ent - almoco);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

const DayTimeline: React.FC<{ record: any | null; nextAction: string | null }> = React.memo(({ record, nextAction }) => {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setAgora(new Date()), 60000);
    return () => clearInterval(id);
  }, []);
  const feitas = PASSOS.filter((p) => record?.[p.key]).length;
  const horas = horasHoje(record, agora.getHours() * 60 + agora.getMinutes());
  return (
    <div className="mt-5 rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-sm font-bold text-foreground">Hoje</h2>
        <span className="text-xs text-muted-foreground">
          {horas ? `${horas} trabalhadas` : 'Ainda sem registos'} · {feitas} de 4
        </span>
      </div>
      <ol className="relative grid grid-cols-4 gap-1">
        <span className="absolute left-[12%] right-[12%] top-4 h-0.5 bg-border" aria-hidden="true" />
        {PASSOS.map((p, i) => {
          const hora = record?.[p.key] ? String(record[p.key]).slice(0, 5) : null;
          const atual = !hora && nextAction === p.key;
          return (
            <li key={p.key} className="relative flex flex-col items-center gap-1 text-center">
              <span
                className={`z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-extrabold ${
                  hora
                    ? 'border-success bg-success text-white'
                    : atual
                      ? 'border-accent bg-accent/15 text-teal-ink'
                      : 'border-border bg-card text-muted-foreground/70'
                }`}
              >
                {hora ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <span className="text-xs font-semibold text-foreground">{p.label}</span>
              <span className={`font-mono text-xs tabular-nums ${hora ? 'font-bold text-foreground' : 'text-muted-foreground/70'}`}>{hora ?? '—'}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
});
DayTimeline.displayName = 'DayTimeline';


const UnifiedTimeRegistration: React.FC = () => {
  const [isRegistering, setIsRegistering] = useState(false);
  const [registrationPhase, setRegistrationPhase] = useState<'idle' | 'gps' | 'saving'>('idle');
  const [lastRegistration, setLastRegistration] = useState<TimeRegistration | null>(null);
  const [allowedLocations, setAllowedLocations] = useState<AllowedLocation[]>([]);
  const [loadingLocations, setLoadingLocations] = useState<boolean>(true);
  const [cooldownEndTime, setCooldownEndTime] = useState<number | null>(null);
  const [remainingCooldown, setRemainingCooldown] = useState<number | null>(null);
  const registrationLockRef = useRef(false);
  const { user, profile } = useOptimizedAuth();
  const { toast } = useToast();
  const shiftValidation = useWorkShiftValidation();

  const isRemote = profile?.use_location_tracking === false;

  const online = useOnlineStatus();
  const { pendingCount, syncing, syncNow, refreshCount } = useOfflineSync();

  // Carregar localizações ativas (com fallback offline)
  useEffect(() => {
    const loadAllowed = async () => {
      try {
        setLoadingLocations(true);

        // OFFLINE: ler do cache local
        if (!navigator.onLine) {
          if (profile?.id) {
            const cache = await loadOfflineCache(profile.id);
            if (cache && isCacheFresh(cache)) {
              setAllowedLocations(cache.allowedLocations || []);
            } else {
              setAllowedLocations([]);
              toast({
                title: 'Sem conexão',
                description: cache
                  ? `Cache expirado (${ageInDays(cache)}d). Conecte-se à internet para atualizar as obras permitidas.`
                  : 'Conecte-se à internet ao menos uma vez para baixar as obras permitidas.',
                variant: 'destructive',
              });
            }
          }
          return;
        }

        if (!profile?.id) {
          setAllowedLocations([]);
          return;
        }
        const formatted = await fetchAllowedLocationsForEmployee(profile.id);
        setAllowedLocations(formatted);
        if (formatted.length === 0) {
          toast({
            title: 'Nenhuma obra liberada',
            description: 'Não há obras permitidas para o seu cadastro. Fale com o RH.',
            variant: 'destructive',
          });
        }

        // Persist no cache offline (mantém shift cache existente)
        if (profile?.id) {
          const existing = await loadOfflineCache(profile.id);
          await saveOfflineCache({
            userId: profile.id,
            allowedLocations: formatted,
            shift: existing?.shift || null,
            cachedAt: Date.now(),
          });
        }
      } catch (err) {
        console.error('Erro ao carregar localizações permitidas:', err);
        toast({ title: 'Erro', description: 'Falha ao carregar localizações permitidas.', variant: 'destructive' });
        setAllowedLocations([]);
      } finally {
        setLoadingLocations(false);
      }
    };
    loadAllowed();
  }, [toast, profile?.id, online]);

  // Restaurar cooldown salvo (uma vez).
  useEffect(() => {
    const stored = localStorage.getItem('timeRegistrationCooldown');
    if (!stored) return;
    const end = Number(stored);
    if (!Number.isNaN(end) && end > Date.now()) {
      setCooldownEndTime(end);
      setRemainingCooldown(end - Date.now());
    } else {
      localStorage.removeItem('timeRegistrationCooldown');
    }
  }, []);

  // Contagem só roda quando existe cooldown ativo.
  useEffect(() => {
    if (cooldownEndTime === null) return;
    const tick = () => {
      const left = cooldownEndTime - Date.now();
      if (left <= 0) {
        setCooldownEndTime(null);
        setRemainingCooldown(null);
        localStorage.removeItem('timeRegistrationCooldown');
      } else {
        setRemainingCooldown(left);
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [cooldownEndTime]);

  const formatRemaining = (ms: number) => {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const { location, loading, error, validationResult, isValidating, canRegister, calibration, validateLocation, calibrateForCurrentLocation, refreshLocation, forceFreshLocation, clearCalibration, gpsQuality, debug } = useUnifiedLocation(allowedLocations, true);

  const fetchLastRegistration = useCallback(async () => {
    if (!profile?.id) return;
    const today = format(new Date(), 'yyyy-MM-dd');
    let serverRecord: TimeRegistration | null = null;
    let serverLoadFailed = false;
    try {
      if (navigator.onLine) {
        const { data, error } = await supabase
          .from('time_records')
          .select('*')
          .eq('user_id', profile.id)
          .eq('date', today)
          .in('status', ['active', 'approved'])
          .maybeSingle();
        if (error) throw error;
        serverRecord = data as TimeRegistration | null;
      }
    } catch (err) {
      serverLoadFailed = true;
      console.error('Erro ao buscar último registro:', err);
    }

    const pending = (await listQueue()).filter((entry) =>
      entry.user_id === profile.id && entry.date === today
    );
    const effective: any = serverRecord
      ? { ...serverRecord, locations: { ...((serverRecord.locations as Record<string, any>) || {}) } }
      : { user_id: profile.id, date: today, status: 'active', locations: {} };

    for (const entry of pending) {
      if (!effective[entry.action]) effective[entry.action] = entry.action_time;
      effective.locations = { ...effective.locations, ...entry.locations };
    }

    setLastRegistration((current) => {
      if (serverLoadFailed && pending.length === 0 && current?.date === today) return current;
      return serverRecord || pending.length > 0 ? effective as TimeRegistration : null;
    });
  }, [profile?.id]);

  useEffect(() => { fetchLastRegistration(); }, [fetchLastRegistration]);

  // Resolve o endereço da rua depois da gravação e atualiza apenas esse texto.
  const resolveAddressInBackground = useCallback(async (
    date: string,
    action: string,
    lat: number,
    lon: number
  ) => {
    if (!profile?.id) return;
    try {
      const geo = await withTimeout(reverseGeocode(lat, lon), 5000);
      const address = geo?.address;
      if (!address) return;

      const { data } = await supabase
        .from('time_records')
        .select('id, locations')
        .eq('user_id', profile.id)
        .eq('date', date)
        .in('status', ['active', 'approved'])
        .maybeSingle();
      if (!data?.id) return;

      const locations = { ...((data.locations as Record<string, any>) || {}) };
      if (!locations[action]) return;
      locations[action] = { ...locations[action], address };

      await supabase.from('time_records').update({ locations }).eq('id', data.id);
    } catch {
      // O endereço é apenas informativo — falhar aqui não afeta o ponto.
    }
  }, [profile?.id]);

  const handleTimeRegistration = async () => {
    if (registrationLockRef.current) return;
    if (!profile) {
      toast({ title: 'Erro', description: 'Perfil não disponível.', variant: 'destructive' });
      return;
    }

    if (cooldownEndTime && cooldownEndTime > Date.now()) {
      toast({ title: 'Aguarde', description: `O próximo registro estará disponível em ${formatRemaining(cooldownEndTime - Date.now())}.` });
      return;
    }

    registrationLockRef.current = true;
    setIsRegistering(true);
    setRegistrationPhase('gps');

    const today = format(new Date(), 'yyyy-MM-dd');
    const now = new Date();

    try {
      logRegistrationAttempt({ stage: 'starting' });

      // Combinar a linha do servidor com batidas pendentes antes de definir a próxima ação.
      let existing: any = lastRegistration?.date === today ? { ...lastRegistration } : null;
      const pendingToday = (await listQueue()).filter((entry) => entry.user_id === profile.id && entry.date === today);
      for (const pending of pendingToday) {
        existing ||= { user_id: profile.id, date: today, status: 'active', locations: {} };
        if (!existing[pending.action]) existing[pending.action] = pending.action_time;
        existing.locations = { ...(existing.locations || {}), ...pending.locations };
      }

      const action = getNextActionFromRecord(existing);
      if (!action) {
        toast({ title: 'Concluído', description: 'Todas as marcações do dia já foram registradas.' });
        return;
      }

      // Coletar localização fresca no momento exato da batida.
      let lat = location?.latitude ?? 0;
      let lon = location?.longitude ?? 0;
      let ts = location ? new Date(location.timestamp) : now;
      let freshValidation = validationResult;

      const leituraRecente =
        validationResult?.valid && validationResult.location &&
        Date.now() - validationResult.location.timestamp < LEITURA_RECENTE_MS;

      if (!isRemote) {
        if (!leituraRecente) toast({ title: 'Aguarde', description: 'Confirmando localização GPS...', duration: 1500 });
        // Leitura dentro da obra há menos de 1 minuto: grava já, sem voltar a esperar pelo GPS.
        const fresh = leituraRecente ? validationResult! : await forceFreshLocation();
        freshValidation = fresh;
        if (fresh.location) {
          lat = fresh.location.latitude;
          lon = fresh.location.longitude;
          ts = new Date(fresh.location.timestamp);
        }
        logRegistrationAttempt({
          stage: 'gps',
          action,
          gpsAccuracy: fresh.gpsAccuracy,
          distance: fresh.distance,
          locationName: fresh.closestLocation?.name,
          message: leituraRecente ? `leitura recente · ${fresh.message}` : fresh.gpsProblem ? `gps:${fresh.gpsProblem}` : fresh.message,
        });
        if (!fresh.valid) {
          toast({ title: 'Localização não confirmada', description: fresh.message || 'Sinal GPS instável. Tente novamente.', variant: 'destructive' });
          return;
        }
      } else if (!lat || !lon) {
        const gps = await getCurrentGPS();
        if (gps) { lat = gps.latitude; lon = gps.longitude; ts = new Date(gps.timestamp); }
      }

      setRegistrationPhase('saving');

      // Montar entrada locations[action] — o endereço da rua é resolvido DEPOIS
      // da gravação, para não atrasar a batida.
      let entry: any = {};
      if (isRemote) {
        entry = {
          address: 'Remoto',
          distance: 10,
          latitude: lat || null,
          longitude: lon || null,
          timestamp: ts.toISOString(),
          locationName: 'Remoto',
        };
      } else {
        if (!lat || !lon) { toast({ title: 'Erro', description: 'Localização não disponível. Tente novamente.', variant: 'destructive' }); return; }
        const dist = Math.round(freshValidation?.distance ?? 0);
        entry = {
          address: `Coordenadas: ${lat.toFixed(6)}, ${lon.toFixed(6)}`,
          distance: Number.isFinite(dist) ? dist : 0,
          latitude: lat,
          longitude: lon,
          timestamp: ts.toISOString(),
          locationName: freshValidation?.closestLocation?.name || 'Desconhecido',
          ...(freshValidation?.closestLocation?.id ? { locationId: freshValidation.closestLocation.id } : {}),
          // Aceitamos leituras imprecisas desde que dentro do raio; a precisão fica
          // gravada para o RH auditar a incerteza da batida.
          gpsAccuracy: Number.isFinite(freshValidation?.gpsAccuracy) ? Math.round(freshValidation!.gpsAccuracy!) : null,
        };
      }

      // Construir objeto locations mesclado
      const mergedLocations = mergeTimeRecordLocations(
        existing?.locations as Record<string, any> | undefined,
        action,
        entry
      );

      // Valor do campo de tempo com ajuste automático baseado no turno
      let actionTime = now.toTimeString().split(' ')[0].substring(0, 5);
      
      // Se tem turno definido, aplicar ajuste de horário baseado na tolerância
      if (shiftValidation.hasShift && shiftValidation.shiftSchedule) {
        const schedule = shiftValidation.shiftSchedule;
        const tolerances = shiftValidation.shiftTolerances;
        
        // Determinar qual horário oficial e tolerância usar baseado na ação
        let scheduleTime: string | null = null;
        let tolerance = 15;
        
        if (action === 'clock_in' && schedule.start_time) {
          scheduleTime = schedule.start_time;
          tolerance = tolerances.early_tolerance_minutes;
        } else if (action === 'lunch_start' && schedule.break_start_time) {
          scheduleTime = schedule.break_start_time;
          tolerance = tolerances.break_tolerance_minutes;
        } else if (action === 'lunch_end' && schedule.break_end_time) {
          scheduleTime = schedule.break_end_time;
          tolerance = tolerances.break_tolerance_minutes;
        } else if (action === 'clock_out' && schedule.end_time) {
          scheduleTime = schedule.end_time;
          tolerance = tolerances.late_tolerance_minutes;
        }
        
        // Se há horário oficial, calcular ajuste
        if (scheduleTime) {
          actionTime = calculateAdjustedTime(now, scheduleTime, tolerance);
          console.log(`🕐 Ajuste de horário: ${now.toTimeString().split(' ')[0].substring(0, 5)} → ${actionTime} (oficial: ${scheduleTime}, tolerância: ${tolerance}min)`);
        }
      }

      const labelMap: Record<string, string> = {
        clock_in: 'Entrada',
        lunch_start: 'Início do almoço',
        lunch_end: 'Volta do almoço',
        clock_out: 'Saída',
      };

      const queueLocally = async () => {
        await enqueueRegistration({
          user_id: profile.id,
          date: today,
          action,
          action_time: actionTime,
          locations: { [action]: entry },
        });
        logRegistrationAttempt({
          stage: 'queued',
          action,
          gpsAccuracy: freshValidation?.gpsAccuracy,
          distance: freshValidation?.distance,
          locationName: freshValidation?.closestLocation?.name,
        });
        await refreshCount();
        await fetchLastRegistration();
      };

      let preserved = false;
      if (!navigator.onLine) {
        // OFFLINE: enfileirar localmente — validação de obra já passou contra o cache.
        await queueLocally();
        preserved = true;
        toast({
          title: 'Ponto registrado offline',
          description: `${labelMap[action]} será sincronizada quando houver internet.`,
        });
      } else {
        try {
          if (existing?.id) {
            const updateData: any = { locations: mergedLocations, updated_at: now.toISOString() };
            updateData[action] = actionTime;
            const { error } = await withAbortTimeout((signal) =>
              supabase.from('time_records').update(updateData).eq('id', existing.id).abortSignal(signal)
            );
            if (error) throw error;
          } else {
            const insertData: any = {
              user_id: profile.id,
              date: today,
              status: 'active',
              locations: mergedLocations,
            };
            insertData[action] = actionTime;
            const { error } = await withAbortTimeout((signal) =>
              supabase.from('time_records').insert(insertData).abortSignal(signal)
            );
            if (error) throw error;
          }

          preserved = true;
          logRegistrationAttempt({ stage: 'saved', action, gpsAccuracy: freshValidation?.gpsAccuracy, distance: freshValidation?.distance, locationName: freshValidation?.closestLocation?.name });
          const obraLabel = entry.locationName || freshValidation?.closestLocation?.name;
          toast({
            title: 'Ponto registrado',
            description: obraLabel
              ? `${labelMap[action]} registrada em ${obraLabel}.`
              : `${labelMap[action]} foi enviada com sucesso.`,
          });
          // Completar o endereço da rua em segundo plano, sem travar a tela.
          if (lat && lon) void resolveAddressInBackground(today, action, lat, lon);
          await fetchLastRegistration();
        } catch (saveError) {
          if (!isRecoverableNetworkError(saveError)) throw saveError;

          // O request pode ter chegado ao servidor antes de a ligação cair.
          // Enfileirar sem confirmar duplicaria a batida.
          preserved = true;
          if (await serverHasAction(profile.id, today, action)) {
            logRegistrationAttempt({
              stage: 'saved',
              action,
              gpsAccuracy: freshValidation?.gpsAccuracy,
              distance: freshValidation?.distance,
              locationName: freshValidation?.closestLocation?.name,
            });
            toast({ title: 'Ponto registrado', description: `${labelMap[action]} já estava confirmada no servidor.` });
            if (lat && lon) void resolveAddressInBackground(today, action, lat, lon);
            await fetchLastRegistration();
          } else {
            await queueLocally();
            toast({
              title: 'Ponto guardado no aparelho',
              description: `${labelMap[action]} será enviada automaticamente quando a ligação estabilizar.`,
            });
          }
        }
      }

      if (preserved) {
        const end = Date.now() + COOLDOWN_MS;
        setCooldownEndTime(end);
        setRemainingCooldown(COOLDOWN_MS);
        localStorage.setItem('timeRegistrationCooldown', String(end));
      }
    } catch (e: any) {
      console.error('Falha ao registrar:', e);
      logRegistrationAttempt({ stage: 'failed', errorCode: e?.code, message: e?.message });
      toast({ title: 'Não foi possível registrar', description: getRegistrationErrorMessage(e), variant: 'destructive' });
    } finally {
      registrationLockRef.current = false;
      setIsRegistering(false);
      setRegistrationPhase('idle');
    }
  };

  // O estado prévio do GPS é apenas informativo. A decisão definitiva é feita
  // com uma nova coleta ao tocar, evitando bloquear por uma leitura antiga/instável.
  const emCooldown = cooldownEndTime !== null && cooldownEndTime > Date.now();
  // Próxima marcação (só para mostrar no botão; a gravação volta a calcular ao tocar)
  const nextAction = getNextActionFromRecord(lastRegistration?.date === format(new Date(), 'yyyy-MM-dd') ? lastRegistration : null);
  const diaConcluido = nextAction === null;
  const buttonDisabled = isRegistering || emCooldown || diaConcluido;

  const ACAO: Record<NonNullable<typeof nextAction>, { titulo: string; Icon: typeof LogIn }> = {
    clock_in: { titulo: 'Registar\nentrada', Icon: LogIn },
    lunch_start: { titulo: 'Iniciar\nalmoço', Icon: Coffee },
    lunch_end: { titulo: 'Voltar do\nalmoço', Icon: Coffee },
    clock_out: { titulo: 'Registar\nsaída', Icon: LogOut },
  };
  const textoBotao = registrationPhase === 'gps'
    ? 'A confirmar\nGPS…'
    : registrationPhase === 'saving'
      ? 'A gravar…'
      : diaConcluido
        ? 'Dia\nconcluído'
        : emCooldown && remainingCooldown !== null
          ? `Aguarde\n${formatRemaining(remainingCooldown)}`
          : ACAO[nextAction!].titulo;
  const IconeBotao = isRegistering ? Loader2 : diaConcluido ? CheckCircle2 : emCooldown ? Timer : ACAO[nextAction!].Icon;
  const corBotao = buttonDisabled
    ? 'bg-muted text-muted-foreground'
    : nextAction === 'clock_out'
      ? 'bg-gradient-to-br from-[#FDBA74] via-warning to-[#EA580C] text-white'
      : 'bg-gradient-to-br from-[#3FE0CF] via-accent to-[#0EA593] text-navy';

  // Local antes de tocar (informativo)
  const dist = Math.round(validationResult?.distance ?? 0);
  const obra = validationResult?.closestLocation?.name;
  const qualidade = gpsQuality?.quality ? { EXCELENTE: 'GPS excelente', BOM: 'GPS bom', REGULAR: 'GPS regular', RUIM: 'GPS fraco' }[gpsQuality.quality] : null;
  let local: { tom: 'ok' | 'mau' | 'neutro'; texto: string };
  if (isRemote) local = { tom: 'ok', texto: 'Trabalho remoto · sem verificação de obra' };
  else if (validationResult?.gpsProblem && !isValidating) local = { tom: 'mau', texto: PROBLEMA_GPS_CURTO[validationResult.gpsProblem] };
  else if (loading || loadingLocations) local = { tom: 'neutro', texto: 'A obter a sua localização…' };
  else if (obra && canRegister) local = { tom: 'ok', texto: `${obra} · ${dist} m${qualidade ? ` · ${qualidade}` : ''}` };
  else if (obra) local = { tom: 'mau', texto: `A ${dist >= 1000 ? `${(dist / 1000).toFixed(1).replace('.', ',')} km` : `${dist} m`} de ${obra}` };
  else if (error) local = { tom: 'mau', texto: error };
  else local = { tom: 'neutro', texto: 'Localização ainda não disponível' };

  const agora = new Date();
  const hora = agora.getHours();
  const saudacao = hora < 12 ? 'Bom dia' : hora < 20 ? 'Boa tarde' : 'Boa noite';
  const nome = profile?.name || user?.email || '';
  const primeiroNome = nome.split(/[\s@]/)[0];
  const iniciais = nome.split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

  return (
    <div className="min-h-screen bg-background pb-8">
      {/* Topo: saudação, relógio e estado da ligação */}
      <div className="bg-gradient-to-br from-navy via-[#062E5C] to-[#0A5878] px-4 pb-20 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-accent text-sm font-extrabold text-navy">
              {iniciais || '?'}
            </span>
            <div className="min-w-0">
              <p className="text-xs text-white/60">{saudacao},</p>
              <p className="truncate text-base font-bold leading-tight">{nome}</p>
            </div>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2">
            {!online && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold">
                <WifiOff className="h-3.5 w-3.5" /> Offline
              </span>
            )}
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={() => online && !syncing && syncNow()}
                title={online ? 'Tocar para enviar agora' : 'A aguardar internet'}
                className="inline-flex items-center gap-1 rounded-full bg-warning px-2.5 py-1 text-xs font-bold text-white"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                {syncing ? 'A enviar…' : `${pendingCount} por enviar`}
              </button>
            )}
          </div>
        </div>
        <LiveClock />
      </div>

      <div className="mx-auto max-w-xl px-4">
        {/* Botão principal com a próxima marcação */}
        <div className="-mt-16 flex flex-col items-center gap-3">
          <div className="rounded-full bg-card p-2.5 shadow-[0_18px_34px_-16px_rgba(2,27,64,0.55)]">
            <button
              type="button"
              onClick={handleTimeRegistration}
              disabled={buttonDisabled}
              aria-label={textoBotao.replace('\n', ' ')}
              className={`flex h-36 w-36 flex-col items-center justify-center gap-1.5 rounded-full text-center text-[15px] font-extrabold leading-tight shadow-[inset_0_-6px_0_rgba(2,27,64,0.12)] transition-transform active:scale-95 disabled:active:scale-100 sm:h-40 sm:w-40 ${corBotao}`}
            >
              <IconeBotao className={`h-7 w-7 ${isRegistering ? 'animate-spin' : ''}`} />
              <span className="whitespace-pre-line">{textoBotao}</span>
            </button>
          </div>

          <span
            className={`inline-flex max-w-full items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${
              local.tom === 'ok' ? 'bg-accent/15 text-teal-ink' : local.tom === 'mau' ? 'bg-destructive/12 text-danger-ink' : 'bg-muted text-muted-foreground'
            }`}
          >
            {local.tom === 'neutro' && !isRemote ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5 flex-shrink-0" />}
            <span className="truncate">{local.texto}</span>
          </span>

          {local.tom === 'mau' && !isRemote && (
            validationResult?.gpsProblem || (!validationResult?.valid && !validationResult?.closestLocation && validationResult?.message) ? (
              <div className="w-full max-w-sm rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-center">
                <p className="text-xs leading-relaxed text-foreground">{validationResult?.message}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  disabled={isValidating || isRegistering}
                  onClick={() => void refreshLocation()}
                >
                  {isValidating ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <MapPin className="mr-1 h-4 w-4" />}
                  {validationResult?.gpsProblem === 'permissao' ? 'Permitir localização' : 'Tentar de novo'}
                </Button>
              </div>
            ) : (
              <p className="max-w-xs text-center text-xs text-muted-foreground">
                Aproxime-se da obra. Ao tocar, o GPS é lido de novo antes de gravar.
              </p>
            )
          )}

          <div className="flex items-center gap-3 text-xs font-semibold">
            <button type="button" onClick={calibrateForCurrentLocation} className="text-secondary hover:underline">
              Calibrar GPS
            </button>
            {!isRemote && location && (
              <a
                href={`https://www.google.com/maps?q=${location.latitude},${location.longitude}`}
                target="_blank"
                rel="noreferrer"
                className="text-secondary hover:underline"
              >
                Ver no mapa
              </a>
            )}
          </div>
        </div>

        {/* Avisos para o funcionário */}
        {user && (
          <div className="mt-5">
            <AnnouncementNotification userId={user.id} />
          </div>
        )}

        {/* Linha do dia */}
        <DayTimeline record={lastRegistration?.date === format(new Date(), 'yyyy-MM-dd') ? lastRegistration : null} nextAction={nextAction} />
      </div>
    </div>
  );
};

export default UnifiedTimeRegistration;
