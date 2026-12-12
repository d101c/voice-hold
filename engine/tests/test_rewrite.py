from types import SimpleNamespace

from voice_hold_engine import rewrite as rw


class FakeClient:
    def __init__(self, text='', stop='end_turn', fail=False):
        self.calls = []
        self.messages = self
        self._text, self._stop, self._fail = text, stop, fail

    def create(self, **kw):
        self.calls.append(kw)
        if self._fail:
            raise RuntimeError('boom')
        return SimpleNamespace(stop_reason=self._stop, content=[SimpleNamespace(type='text', text=self._text)])


def test_cloud_answer_is_cleaned(monkeypatch):
    monkeypatch.setattr(rw, 'rewrite_local', lambda *a, **k: 'LOCAL')
    c = FakeClient('"Bonjour Léa,\n\nÀ jeudi."')
    out = rw.rewrite('bonjour léa à jeudi', 'formal email', cloud={'provider': 'anthropic', 'model': ''}, client=c)
    assert out == 'Bonjour Léa,\n\nÀ jeudi.'
    sent = c.calls[0]
    assert sent['model'] == rw.CLOUD_MODEL
    assert '<text>\nbonjour léa à jeudi\n</text>' in sent['messages'][0]['content']
    assert 'formal email' in sent['messages'][0]['content']


def test_cloud_failure_or_refusal_falls_back_to_local(monkeypatch):
    monkeypatch.setattr(rw, 'rewrite_local', lambda *a, **k: 'LOCAL')
    assert rw.rewrite('x', 'y', cloud={'provider': 'anthropic'}, client=FakeClient(fail=True)) == 'LOCAL'
    assert rw.rewrite('x', 'y', cloud={'provider': 'anthropic'}, client=FakeClient('no', stop='refusal')) == 'LOCAL'


def test_no_cloud_uses_local_only(monkeypatch):
    monkeypatch.setattr(rw, 'rewrite_local', lambda *a, **k: 'LOCAL')
    assert rw.rewrite('x', 'y') == 'LOCAL'


def test_local_missing_model_gives_nothing(monkeypatch):
    monkeypatch.setattr(rw.llamacpp, 'missing', lambda: ['model'])
    assert rw.rewrite_local('x', 'y') == ''


def test_local_answer_is_cleaned(monkeypatch):
    monkeypatch.setattr(rw.llamacpp, 'missing', lambda: [])
    monkeypatch.setattr(rw.llamacpp, 'ensure', lambda: True)
    monkeypatch.setattr(rw.llamacpp, 'chat', lambda msgs, **k: '<text>\nPlus court.\n</text>')
    assert rw.rewrite_local('un texte bien trop long', 'shorter') == 'Plus court.'


def test_empty_text_or_instruction():
    assert rw.rewrite('', 'shorter') == ''
    assert rw.rewrite('text', '  ') == ''


# -- translation --------------------------------------------------------------

def test_local_translation_has_its_own_short_prompt_with_examples():
    msgs = rw.translate_messages('Bonjour Marc.', 'English')
    assert msgs[0]['role'] == 'system' and 'into English' in msgs[0]['content']
    assert 'native speaker' in msgs[0]['content']
    assert msgs[-1] == {'role': 'user', 'content': 'Bonjour Marc.'}
    assert len(msgs) == 2 + 2 * len(rw.TRANSLATE_EXAMPLES['English'])
    assert all(m['role'] in ('user', 'assistant') for m in msgs[1:])
    faithful = rw.translate_messages('x', 'German', 'faithful')[0]['content']
    assert 'Stay close' in faithful and 'native speaker' not in faithful
    assert len(rw.translate_messages('x', 'Polish')) == 2, 'no examples for that language: the instruction alone'


def test_every_example_ends_with_a_sentence_already_in_the_language():
    for language, examples in rw.TRANSLATE_EXAMPLES.items():
        assert examples[-1][0] == examples[-1][1], language


def test_translation_goes_to_the_cloud_with_the_callers_instruction(monkeypatch):
    monkeypatch.setattr(rw, 'translate_local', lambda *a, **k: 'LOCAL')
    c = FakeClient('Hi Marc.')
    out = rw.rewrite('Bonjour Marc.', 'FULL INSTRUCTION', cloud={'provider': 'anthropic'}, client=c,
                     translate={'language': 'English', 'style': 'native', 'mode': ''})
    assert out == 'Hi Marc.'
    assert 'FULL INSTRUCTION' in c.calls[0]['messages'][0]['content']


def test_translation_falls_back_to_the_local_prompt_when_the_cloud_is_unreachable(monkeypatch):
    seen = []
    monkeypatch.setattr(rw, 'translate_local', lambda text, language, style, **k: seen.append((text, language, style)) or 'LOCAL')
    monkeypatch.setattr(rw, 'rewrite_local', lambda *a, **k: 'NOT THIS ONE')
    out = rw.rewrite('Bonjour Marc.', 'FULL', cloud={'provider': 'anthropic'}, client=FakeClient(fail=True),
                     translate={'language': 'English', 'style': 'faithful', 'mode': ''})
    assert out == 'LOCAL' and seen == [('Bonjour Marc.', 'English', 'faithful')]


def test_local_translation_after_a_mode_shapes_first_then_translates(monkeypatch):
    calls = []
    monkeypatch.setattr(rw, 'rewrite_local', lambda text, instruction, **k: calls.append(('mode', text, instruction)) or 'SHAPED')
    monkeypatch.setattr(rw, 'translate_local', lambda text, language, style, **k: calls.append(('translate', text, language)) or 'DONE')
    out = rw.rewrite('bonjour marc', 'email, then translate', translate={'language': 'English', 'mode': 'email'})
    assert out == 'DONE'
    assert calls == [('mode', 'bonjour marc', 'email'), ('translate', 'SHAPED', 'English')]
    # The mode gave nothing: the words as said are translated.
    monkeypatch.setattr(rw, 'rewrite_local', lambda *a, **k: '')
    calls.clear()
    rw.rewrite('bonjour marc', 'x', translate={'language': 'English', 'mode': 'email'})
    assert calls == [('translate', 'bonjour marc', 'English')]


def test_without_a_translation_nothing_changes(monkeypatch):
    monkeypatch.setattr(rw, 'rewrite_local', lambda *a, **k: 'LOCAL')
    monkeypatch.setattr(rw, 'translate_local', lambda *a, **k: 'NO')
    assert rw.rewrite('x', 'y', translate=None) == 'LOCAL'
    assert rw.rewrite('x', 'y', translate={'language': ''}) == 'LOCAL'
