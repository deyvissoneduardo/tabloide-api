import { Transform } from 'class-transformer';
import {
  normalizarCnpj,
  normalizarEmail,
  normalizarEspacos,
  normalizarMultilinha,
  normalizarWhatsappBr,
} from '../utils/text';

const seTexto = (fn: (v: string) => unknown) =>
  Transform(({ value }) => (typeof value === 'string' ? fn(value) : value));

export const NormalizarEspacos = () => seTexto(normalizarEspacos);
export const NormalizarEmail = () => seTexto(normalizarEmail);
export const NormalizarWhatsapp = () => seTexto((v) => normalizarWhatsappBr(v) ?? v);
export const NormalizarCnpj = () => seTexto((v) => (v.trim() === '' ? null : (normalizarCnpj(v) ?? v)));

/**
 * Apara e colapsa espaços; texto vazio vira `vazio` (undefined no cadastro, null na edição,
 * em que null limpa o campo). Usado em campos opcionais que chegam por JSON ou multipart.
 */
export const TextoOpcional = (vazio: undefined | null = undefined) =>
  seTexto((v) => {
    const normalizado = normalizarEspacos(v);
    return normalizado === '' ? vazio : normalizado;
  });

/**
 * Como TextoOpcional, mas preserva as quebras de linha (normalizarMultilinha): para textos que o
 * consumidor vê com a formatação do lojista, como a mensagem do WhatsApp da filial (RN62).
 */
export const TextoOpcionalMultilinha = (vazio: undefined | null = undefined) =>
  seTexto((v) => {
    const normalizado = normalizarMultilinha(v);
    return normalizado === '' ? vazio : normalizado;
  });

/**
 * WhatsApp opcional: texto vazio vira `vazio` (undefined no cadastro, null na edição, em que null
 * limpa o campo); o resto é normalizado como em NormalizarWhatsapp e validado por @IsWhatsappBr.
 */
export const WhatsappOpcional = (vazio: undefined | null = undefined) =>
  seTexto((v) => (v.trim() === '' ? vazio : (normalizarWhatsappBr(v) ?? v)));

/** Multipart só tem texto: "1299" vira 1299. "12.5", "abc" e "" seguem como texto e caem no @IsInt. */
export const InteiroDeFormulario = () => seTexto((v) => (/^-?\d+$/.test(v.trim()) ? Number(v) : v));

/** Cor em maiúsculas, como exige COR_HEX; null segue como null (volta ao padrão). */
export const CorMaiuscula = () => seTexto((v) => v.trim().toUpperCase());

/** Multipart só tem texto: "true" e "false" viram booleano; o resto segue como veio e cai no @IsBoolean. */
export const BooleanoDeFormulario = () => seTexto((v) => (v === 'true' ? true : v === 'false' ? false : v));
