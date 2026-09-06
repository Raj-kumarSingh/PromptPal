from flask import Blueprint, render_template, request, jsonify
from flask_jwt_extended import (
    create_access_token,
    get_jwt_identity,
    jwt_required,
)

from main.chat import ChatManager
from main.models import Conversation, Message, User, db
from main.utils import make_conversation_title

main = Blueprint('main', __name__)

chat_manager = ChatManager()


@main.route('/')
def index():
    """Render the single-page chat interface."""
    return render_template('chat.html')


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------

@main.route('/register', methods=['POST'])
def register():
    data = request.get_json(silent=True) or {}
    username = (data.get('username') or '').strip()
    password = data.get('password') or ''

    if not username or not password:
        return jsonify({'msg': 'Missing username or password'}), 400

    if User.query.filter_by(username=username).first():
        return jsonify({'msg': 'Username already exists'}), 409

    user = User(username=username)
    user.set_password(password)
    db.session.add(user)
    db.session.commit()

    return jsonify({'msg': 'User registered successfully'}), 201


@main.route('/login', methods=['POST'])
def login():
    data = request.get_json(silent=True) or {}
    username = data.get('username') or ''
    password = data.get('password') or ''

    user = User.query.filter_by(username=username).first()
    if not user or not user.check_password(password):
        return jsonify({'msg': 'Invalid username or password'}), 401

    access_token = create_access_token(
        identity=str(user.id),
        additional_claims={'username': user.username},
    )
    return jsonify({
        'msg': 'Login successful',
        'access_token': access_token,
        'username': user.username,
    }), 200


@main.route('/api/me', methods=['GET'])
@jwt_required()
def me():
    user = _current_user()
    if not user:
        return jsonify({'msg': 'User not found'}), 404
    return jsonify({'id': user.id, 'username': user.username}), 200


def _current_user():
    """Look up the User row for the JWT making this request."""
    user_id = get_jwt_identity()
    return db.session.get(User, int(user_id))


# ---------------------------------------------------------------------------
# Chat + conversation history
# ---------------------------------------------------------------------------

@main.route('/api/chat', methods=['POST'])
@jwt_required()
def chat():
    """Send a message, save it, and return the AI's reply."""
    user = _current_user()
    data = request.get_json(silent=True) or {}
    user_message = (data.get('message') or '').strip()
    conversation_id = data.get('conversation_id')

    if not user_message:
        return jsonify({'error': 'No message provided'}), 400

    conversation = _get_owned_conversation(conversation_id, user.id)
    if conversation_id and not conversation:
        return jsonify({'error': 'Conversation not found'}), 404

    is_new_conversation = conversation is None
    if is_new_conversation:
        conversation = Conversation(user_id=user.id, title=make_conversation_title(user_message))
        db.session.add(conversation)
        db.session.flush()  # assign conversation.id before creating messages

    db.session.add(Message(conversation_id=conversation.id, role='user', content=user_message))
    db.session.commit()

    history = [{'role': m.role, 'content': m.content} for m in conversation.messages]
    ai_response = chat_manager.get_response(history)

    db.session.add(Message(conversation_id=conversation.id, role='assistant', content=ai_response))
    db.session.commit()

    return jsonify({
        'response': ai_response,
        'conversation': conversation.to_dict(),
        'is_new_conversation': is_new_conversation,
    })


@main.route('/api/conversations', methods=['GET'])
@jwt_required()
def list_conversations():
    user_id = int(get_jwt_identity())
    conversations = (
        Conversation.query
        .filter_by(user_id=user_id)
        .order_by(Conversation.updated_at.desc())
        .all()
    )
    return jsonify([c.to_dict() for c in conversations])


@main.route('/api/conversations/<int:conversation_id>', methods=['GET'])
@jwt_required()
def get_conversation(conversation_id):
    user_id = int(get_jwt_identity())
    conversation = _get_owned_conversation(conversation_id, user_id)
    if not conversation:
        return jsonify({'error': 'Conversation not found'}), 404
    return jsonify(conversation.to_dict_with_messages())


def _get_owned_conversation(conversation_id, user_id):
    """Fetch a conversation only if it exists and belongs to this user."""
    if not conversation_id:
        return None
    return Conversation.query.filter_by(id=conversation_id, user_id=user_id).first()
