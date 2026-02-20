import { createDeck, drawCard } from './gameLogic.js';
import { renderCardInHand } from './ui.js';

// 게임 상태 초기화
let currentDeck = createDeck();
console.log("게임 세팅 완료. 남은 덱 장수:", currentDeck.length);

// 버튼 이벤트 연결
document.getElementById('draw-btn').addEventListener('click', () => {
    const newCard = drawCard(currentDeck);
    if (newCard) {
        renderCardInHand(newCard);
        console.log("남은 카드:", currentDeck.length);
    }
});