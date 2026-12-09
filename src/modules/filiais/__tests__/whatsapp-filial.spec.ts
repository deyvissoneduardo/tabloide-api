import {
  MENSAGEM_WHATSAPP_PADRAO,
  WHATSAPP_MENSAGEM_MAX,
  mensagemWhatsappEfetiva,
  numeroParaWaMe,
} from '../domain/whatsapp-filial';

describe('Funcionalidade: WhatsApp da filial (RN62, RN63)', () => {
  describe('Cenário: contrato entre repositórios do texto padrão', () => {
    // O Flutter tem um teste com o mesmo literal (front.md §5): mudar aqui exige mudar lá.
    it('Então MENSAGEM_WHATSAPP_PADRAO é exatamente o texto confirmado', () =>
      expect(MENSAGEM_WHATSAPP_PADRAO).toBe(
        'Olá! Vi as ofertas no tabloide digital e gostaria de mais informações.',
      ));

    it('E a mensagem tem até 500 caracteres', () => expect(WHATSAPP_MENSAGEM_MAX).toBe(500));
  });

  describe('Cenário: mensagem nula usa o padrão (D2)', () => {
    it('Então devolve MENSAGEM_WHATSAPP_PADRAO', () =>
      expect(mensagemWhatsappEfetiva(null)).toBe(MENSAGEM_WHATSAPP_PADRAO));
  });

  describe('Cenário: mensagem própria', () => {
    it('Então devolve a mensagem do lojista como está', () =>
      expect(mensagemWhatsappEfetiva('Oi!\nQuero o folheto.')).toBe('Oi!\nQuero o folheto.'));
  });

  describe('Cenário: número para o wa.me (D4)', () => {
    it('Então tira o "+" do começo', () => expect(numeroParaWaMe('+5511987654321')).toBe('5511987654321'));
  });
});
