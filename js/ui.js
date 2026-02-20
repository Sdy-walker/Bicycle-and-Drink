// 손패에 카드 UI 추가
export function renderCardInHand(card) {
    const handDiv = document.getElementById('my-hand');
    const cardEl = document.createElement('div');
    cardEl.className = 'card';
    cardEl.style.borderColor = card.color;
    cardEl.innerHTML = `<strong>${card.value}</strong><br><small>${card.type}</small>`;
    
    // 클릭 시 카드를 내는 동작 (테스트용)
    cardEl.addEventListener('click', () => {
        alert(`${card.type} ${card.value} 카드를 냈습니다!`);
        handDiv.removeChild(cardEl); // 손패에서 제거
    });

    handDiv.appendChild(cardEl);
}