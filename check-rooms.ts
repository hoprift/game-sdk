import * as Kern from '../Studio/node_modules/@kern/runtime/index.js'
import {createGameRoom,joinGameRoom} from './rooms.js'
import type {WebSocket} from '../castaway/node_modules/@types/ws/index'
declare const socket: WebSocket
const rules={id:'sprint',maxPlayers:2}
createGameRoom(Kern,rules,{room:'track',authorize(s:WebSocket){return 'a'},simulate(){return {entities:{a:{position:[0,0,0]}}}}}).attach(socket)
joinGameRoom(Kern,rules,{room:'track',async dial(){return new globalThis.WebSocket('ws://localhost')},invite(){}})
