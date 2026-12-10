-- Versão mínima da app TC Ponto e link para a atualizar (lidos pela app instalada).
insert into public.system_settings (setting_key, setting_value, description)
select v.k, v.val, v.d from (values
  ('tcponto_versao_minima', '0', 'Versão mínima da app TC Ponto (ex.: 6.2). Telemóveis com versão inferior veem o ecrã "Atualize a app". 0 = desligado.'),
  ('tcponto_link_atualizacao', '', 'Link para descarregar a versão nova do TC Ponto (Play Store ou APK).')
) v(k, val, d)
where not exists (select 1 from public.system_settings s where s.setting_key = v.k);
