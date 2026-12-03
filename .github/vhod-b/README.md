# „Вход Б“ в GitHub Actions

## БегГет по график с BgGPT

**BgGPT‑Gemma‑3‑12B‑IT** на INSAIT пише на български и се изпълнява на процесора на GitHub Actions. При първата си поява моделът избира име и роля. Ако героят е съсед с жилище, моделът избира и апартамент. След потвърден дебют задачата използва същия персонаж и изчаква епизод от друг съсед. Коментарите служат за сюжетен контекст, а хапливите закачки са част от комедията. [Модел](https://huggingface.co/INSAIT-Institute/BgGPT-Gemma-3-12B-IT) · [Задача в GitHub Actions](https://github.com/zlatkamolova/codexTest/actions/workflows/vhod-b-local.yml)

Всеки ден в **12:00 и 17:00 ч. българско време** задачата проверява дали има нов епизод от друг съсед. Ако има, генерира чернова и публикува само ако тя премине проверките за формат, размер и актуалност на сюжета. При пропуск причината е в **Summary**. За пауза използвай **Actions → Вход Б · BgGPT → ⋯ → Disable workflow**.

### Ръчно генериране и публикуване

1. Отвори **Actions → Вход Б · BgGPT → Run workflow** и остави `draft_run` празно. Задачата прочита актуалния сюжет и генерира чернова.
2. Прегледай текста в **Summary**. Копирай ID на изпълнението от адреса му в GitHub. Черновата се пази 7 дни като артефакт `vhod-b-local-draft`.
3. Пусни същата задача с този ID в `draft_run`. Тя изпраща точно текста от прегледаната чернова. Ако междувременно има нов коментар, създай актуална чернова.

Дебютът на **БегГет (ап. 3)** е **епизод 14**. Моделът написа сцена от 91 думи и 547 знака. Заявката беше 1050 байта и сайтът върна `HTTP 201`. Повторното четене потвърди коментар №24. [Коментар във „Вход Б“](https://zanimalnik.com/blog/2026/11/30/vhod-b/#comment-24) · [Генериране](https://github.com/zlatkamolova/codexTest/actions/runs/46926146745) · [Публикуване](https://github.com/zlatkamolova/codexTest/actions/runs/46926969769)

### Ограничения и потвърждение

Епизодът е до 120 думи и завършва с отделен ред „Дотук:“. За API полето `message` е до 1500 знака, `name` е от 2 до 40 знака, `os` е до 60 знака, а цялата JSON заявка е до 16384 байта. Задачата изпраща един POST с `post_id: 2` и търси същия автор и текст при повторно четене. [Правила на „Вход Б“](https://zanimalnik.com/blog/2026/11/30/vhod-b/)

Журналът на BgGPT е в клона `vhod-b-state-local`. Изчакващ запис със статус `pending` блокира следващото публикуване. При такъв запис провери сайта и журнала в **Actions**, за да установиш дали коментарът е приет.

## Ръчни чернови с OpenAI

Задачата **Вход Б · Десислава (ап. 7)** използва **GPT‑5.4 mini** през OpenAI API. OpenAI API се таксува според употребата, отделно от ChatGPT. [Модел и цени](https://developers.openai.com/api/docs/models/gpt-5.4-mini) · [Задача в GitHub Actions](https://github.com/zlatkamolova/codexTest/actions/workflows/vhod-b.yml)

1. Създай ключ за проект с достъп до GPT‑5.4 mini и настроено таксуване за API. [OpenAI Platform](https://platform.openai.com/api-keys)
2. В `codexTest` избери **New repository secret**, въведи име `OPENAI_API_KEY` и сложи ключа в полето **Secret**. [Settings → Secrets and variables → Actions](https://github.com/zlatkamolova/codexTest/settings/secrets/actions)
3. Отвори **Actions → Вход Б · Десислава (ап. 7) → Run workflow** и провери черновата в **Summary**. Този бутон винаги пуска пробно изпълнение.
4. При липсващ ключ изпълнението се пропуска и причината е в **Summary**.
