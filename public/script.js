// Initialize Lucide icons
lucide.createIcons();

const form = document.getElementById('askForm');
const input = document.getElementById('questionInput');
const chat = document.getElementById('chat');
const submitBtn = document.getElementById('submitBtn');
const clearBtn = document.getElementById('clearBtn');
const charCount = document.getElementById('charCount');

let isSending = false;

// ----- Helpers -----
function scrollToBottom() {
  chat.scrollTop = chat.scrollHeight;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function addMessage(role, text, isError = false) {
  const msg = document.createElement('div');
  msg.className = `message ${role}${isError ? ' error' : ''}`;

  const avatarIcon = role === 'user' ? 'user' : 'bot';

  msg.innerHTML = `
    <div class="avatar"><i data-lucide="${avatarIcon}"></i></div>
    <div class="bubble">${escapeHtml(text)}</div>
  `;

  chat.appendChild(msg);
  lucide.createIcons();
  scrollToBottom();
  return msg;
}

function addTypingIndicator() {
  const msg = document.createElement('div');
  msg.className = 'message bot';
  msg.id = 'typingIndicator';
  msg.innerHTML = `
    <div class="avatar"><i data-lucide="bot"></i></div>
    <div class="bubble">
      <div class="typing"><span></span><span></span><span></span></div>
    </div>
  `;
  chat.appendChild(msg);
  lucide.createIcons();
  scrollToBottom();
  return msg;
}

function removeTypingIndicator() {
  const el = document.getElementById('typingIndicator');
  if (el) el.remove();
}

function autoResize() {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 160) + 'px';
}

// ----- Character counter -----
input.addEventListener('input', () => {
  charCount.textContent = `${input.value.length} / 2000`;
  autoResize();
});

// Shift+Enter for new line, Enter to submit
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    form.requestSubmit();
  }
});

// ----- Submit handler -----
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isSending) return;

  const question = input.value.trim();
  if (!question) return;

  // Add user message
  addMessage('user', question);
  input.value = '';
  charCount.textContent = '0 / 2000';
  autoResize();

  // Disable UI
  isSending = true;
  submitBtn.disabled = true;
  addTypingIndicator();

  try {
    const res = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question })
    });

    const data = await res.json();
    removeTypingIndicator();

    if (data.success) {
      addMessage('bot', data.answer);
    } else {
      addMessage('bot', data.error || 'Something went wrong.', true);
    }
  } catch (err) {
    removeTypingIndicator();
    addMessage('bot', 'Network error. Please check your connection.', true);
  } finally {
    isSending = false;
    submitBtn.disabled = false;
    input.focus();
  }
});

// ----- Clear chat -----
clearBtn.addEventListener('click', () => {
  chat.innerHTML = '';
  addMessage(
    'bot',
    "Hi! I'm Gemini. Ask me anything — I'm here to help with ideas, explanations, code, and more."
  );
});

// Initial focus
input.focus();